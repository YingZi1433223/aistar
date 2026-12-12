import { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, MicOff, PhoneOff, Phone, Video } from 'lucide-react';
import { onWsEvent, wsRawSend, type WsEvent } from '../../services/real';

type Mode = 'audio' | 'video';

interface StartReq {
  convId: string;
  peer: string;
  peerName: string;
  mode: Mode;
}

let startListener: ((r: StartReq) => void) | null = null;

export function requestCall(req: StartReq) {
  if (startListener) startListener(req);
}

const RTC_CFG: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }],
};

interface CallState {
  on: boolean;
  conv: string;
  peer: string;
  peerName: string;
  mode: Mode;
  state: string;
  incoming: { convId: string; from: string; fromName: string; mode: Mode; sdp: RTCSessionDescriptionInit } | null;
}

const EMPTY: CallState = { on: false, conv: '', peer: '', peerName: '', mode: 'video', state: '', incoming: null };

function mediaFor(mode: Mode): Promise<MediaStream> {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    return Promise.reject(new Error('这个浏览器拿不到麦克风'));
  }
  if (mode === 'audio') {
    return navigator.mediaDevices.getUserMedia({ audio: true }).catch(() => {
      throw new Error('拿不到麦克风，检查一下权限');
    });
  }
  return navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 }, audio: true }).catch(() =>
    navigator.mediaDevices.getUserMedia({ audio: true }).catch(() => {
      throw new Error('拿不到摄像头或麦克风，检查一下权限');
    })
  );
}

export function CallOverlay() {
  const [call, setCall] = useState<CallState>(EMPTY);
  const [muted, setMuted] = useState(false);
  const [err, setErr] = useState('');
  const callRef = useRef(call);
  callRef.current = call;
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const pendingRef = useRef<RTCIceCandidateInit[]>([]);
  const farRef = useRef<HTMLVideoElement | null>(null);
  const nearRef = useRef<HTMLVideoElement | null>(null);

  const sigSend = useCallback((data: Record<string, unknown>) => {
    const c = callRef.current;
    if (!c.conv || !c.peer) return;
    wsRawSend({ type: 'sig', convId: c.conv, to: c.peer, data });
  }, []);

  const teardown = useCallback(
    (notify: boolean) => {
      if (notify) sigSend({ kind: 'hangup' });
      if (pcRef.current) {
        try {
          pcRef.current.close();
        } catch {
          // ignore
        }
      }
      if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop());
      if (farRef.current) farRef.current.srcObject = null;
      if (nearRef.current) nearRef.current.srcObject = null;
      pcRef.current = null;
      streamRef.current = null;
      pendingRef.current = [];
      setMuted(false);
      setCall(EMPTY);
    },
    [sigSend]
  );

  const newPc = useCallback(() => {
    const pc = new RTCPeerConnection(RTC_CFG);
    pc.onicecandidate = (e) => {
      if (e.candidate) sigSend({ kind: 'ice', candidate: e.candidate.toJSON ? e.candidate.toJSON() : e.candidate });
    };
    pc.ontrack = (e) => {
      if (farRef.current && e.streams && e.streams[0]) farRef.current.srcObject = e.streams[0];
      setCall((c) => (c.on ? { ...c, state: '通话中' } : c));
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') setCall((c) => ({ ...c, state: '连接失败，换个网络试试' }));
      else if (pc.connectionState === 'disconnected') setCall((c) => ({ ...c, state: '网络不稳…' }));
    };
    return pc;
  }, [sigSend]);

  const attachLocal = useCallback((pc: RTCPeerConnection) => {
    const st = streamRef.current;
    if (!st) return;
    st.getTracks().forEach((t) => pc.addTrack(t, st));
    if (nearRef.current) nearRef.current.srcObject = st;
  }, []);

  const flush = useCallback((pc: RTCPeerConnection) => {
    const q = pendingRef.current;
    pendingRef.current = [];
    q.forEach((cd) => pc.addIceCandidate(cd).catch(() => {}));
  }, []);

  const start = useCallback(
    async (req: StartReq) => {
      if (callRef.current.on || callRef.current.incoming) return setErr('正在通话中');
      setErr('');
      setCall({ on: true, conv: req.convId, peer: req.peer, peerName: req.peerName, mode: req.mode, state: '正在呼叫…', incoming: null });
      try {
        const st = await mediaFor(req.mode);
        streamRef.current = st;
        setCall((c) => ({ ...c, state: '等待对方接听…' }));
        const pc = newPc();
        pcRef.current = pc;
        attachLocal(pc);
        const off = await pc.createOffer();
        await pc.setLocalDescription(off);
        sigSend({ kind: 'invite', sdp: pc.localDescription, mode: req.mode });
      } catch (e) {
        setErr(e instanceof Error ? e.message : '打不出去');
        teardown(true);
      }
    },
    [attachLocal, newPc, sigSend, teardown]
  );

  const answer = useCallback(async () => {
    const inc = callRef.current.incoming;
    if (!inc) return;
    setErr('');
    setCall({ on: true, conv: inc.convId, peer: inc.from, peerName: inc.fromName, mode: inc.mode, state: '接听中…', incoming: null });
    try {
      const st = await mediaFor(inc.mode);
      streamRef.current = st;
      const pc = newPc();
      pcRef.current = pc;
      attachLocal(pc);
      await pc.setRemoteDescription(inc.sdp);
      flush(pc);
      const ans = await pc.createAnswer();
      await pc.setLocalDescription(ans);
      sigSend({ kind: 'answer', sdp: pc.localDescription });
      setCall((c) => ({ ...c, state: '通话中' }));
    } catch (e) {
      setErr(e instanceof Error ? e.message : '接听失败');
      teardown(true);
    }
  }, [attachLocal, flush, newPc, sigSend, teardown]);

  useEffect(() => {
    startListener = (req) => void start(req);
    return () => {
      startListener = null;
    };
  }, [start]);

  useEffect(() => {
    const off = onWsEvent((ev: WsEvent) => {
      if (ev.type !== 'sig') return;
      const data = (ev.data || {}) as any;
      const cur = callRef.current;
      if (data.kind === 'invite') {
        if (cur.on || cur.incoming) {
          wsRawSend({ type: 'sig', convId: ev.convId, to: ev.from, data: { kind: 'busy' } });
          return;
        }
        setCall({
          on: false,
          conv: String(ev.convId || ''),
          peer: String(ev.from || ''),
          peerName: String(ev.fromName || ''),
          mode: data.mode === 'audio' ? 'audio' : 'video',
          state: '来电',
          incoming: {
            convId: String(ev.convId || ''),
            from: String(ev.from || ''),
            fromName: String(ev.fromName || ''),
            mode: data.mode === 'audio' ? 'audio' : 'video',
            sdp: data.sdp,
          },
        });
        return;
      }
      if (data.kind === 'answer') {
        const pc = pcRef.current;
        if (!pc) return;
        void pc.setRemoteDescription(data.sdp).then(() => {
          flush(pc);
          setCall((c) => ({ ...c, state: '通话中' }));
        });
        return;
      }
      if (data.kind === 'ice') {
        const pc = pcRef.current;
        if (!pc || !data.candidate) return;
        if (pc.remoteDescription) void pc.addIceCandidate(data.candidate).catch(() => {});
        else pendingRef.current.push(data.candidate);
        return;
      }
      if (data.kind === 'reject') {
        setErr('对方没接');
        teardown(false);
        return;
      }
      if (data.kind === 'busy') {
        setErr('对方正在通话');
        teardown(false);
        return;
      }
      if (data.kind === 'hangup') teardown(false);
    });
    return off;
  }, [flush, teardown]);

  const toggleMute = () => {
    const st = streamRef.current;
    if (!st) return;
    const next = !muted;
    st.getAudioTracks().forEach((t) => (t.enabled = !next));
    setMuted(next);
  };

  if (!call.on && !call.incoming) {
    return err ? (
      <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[90] px-4 py-2 rounded-xl bg-[var(--surface-elevated)] border border-[var(--border-strong)] text-xs text-[var(--text-primary)] shadow-xl">
        {err}
        <button type="button" onClick={() => setErr('')} className="ml-3 text-[var(--text-muted)]">
          知道了
        </button>
      </div>
    ) : null;
  }

  // 来电
  if (call.incoming) {
    return (
      <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-6">
        <div className="w-full max-w-xs rounded-2xl bg-[var(--surface)] border border-[var(--border-hairline)] p-6 text-center space-y-4">
          <div className="text-[11px] text-[var(--text-muted)]">
            {call.incoming.mode === 'audio' ? '邀请你语音通话' : '邀请你视频通话'}
          </div>
          <div className="text-lg font-semibold text-[var(--text-primary)]">{call.incoming.fromName || '有人'}</div>
          <div className="flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                sigSend({ kind: 'reject' });
                setCall(EMPTY);
              }}
              className="h-10 px-4 rounded-xl text-xs text-[var(--text-muted)] border border-[var(--border-hairline)]"
            >
              拒绝
            </button>
            <button
              type="button"
              onClick={() => void answer()}
              className="h-10 px-5 rounded-xl text-xs font-medium bg-[var(--accent)] text-white inline-flex items-center gap-2"
            >
              <Phone size={14} />
              接听
            </button>
          </div>
        </div>
      </div>
    );
  }

  const audioOnly = call.mode === 'audio';
  return (
    <div className="fixed inset-0 z-[90] bg-black/90 flex flex-col">
      <div className="relative flex-1 overflow-hidden">
        <video ref={farRef} autoPlay playsInline className={`w-full h-full object-contain ${audioOnly ? 'hidden' : ''}`} />
        {audioOnly && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3">
            <div className="w-28 h-28 rounded-full bg-[var(--surface-elevated)] flex items-center justify-center text-3xl text-[var(--text-primary)]">
              {(call.peerName || '?').slice(0, 1)}
            </div>
            <div className="text-sm text-white/80">{call.peerName || '语音通话'}</div>
          </div>
        )}
        {!audioOnly && (
          <video
            ref={nearRef}
            autoPlay
            playsInline
            muted
            className="absolute right-4 bottom-4 w-28 h-40 rounded-xl object-cover bg-black/40 border border-white/20"
          />
        )}
        <div className="absolute top-6 left-0 right-0 text-center text-xs text-white/70">
          {call.peerName} · {call.state}
        </div>
      </div>
      <div className="h-20 flex items-center justify-center gap-4 shrink-0">
        <button
          type="button"
          onClick={toggleMute}
          className="h-11 w-11 rounded-full inline-flex items-center justify-center bg-white/10 text-white"
          title={muted ? '取消静音' : '静音'}
        >
          {muted ? <MicOff size={18} /> : <Mic size={18} />}
        </button>
        <button
          type="button"
          onClick={() => teardown(true)}
          className="h-12 w-12 rounded-full inline-flex items-center justify-center bg-red-500 text-white"
          title="挂断"
        >
          <PhoneOff size={20} />
        </button>
        {call.mode === 'video' ? <Video size={18} className="text-white/40" /> : null}
      </div>
    </div>
  );
}
