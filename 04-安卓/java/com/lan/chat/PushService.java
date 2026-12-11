package com.lan.chat;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.util.Base64;

import java.io.InputStream;
import java.io.OutputStream;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.SecureRandom;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;

import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;
import javax.net.ssl.TrustManagerFactory;

// 前台服务：保持一条 WebSocket，有新消息就发通知。
// 服务端的 WS 是零依赖手写实现（03-服务端/server.mjs 的 attachWs），只推 {type:'hello'|'msg'|'typing'}。
public class PushService extends Service {
  static final String HOST = "<your-server>"; // 换成真实地址，仓库不放
  static final int PORT = 80;            // 服务器 80 端口同时接 http 和 https（首个字节 0x16 分流）
  static final String CH_FOREGROUND = "aistar_fg";
  static final String CH_MSG = "aistar_msg";
  static final int ID_FOREGROUND = 1001;

  private volatile boolean running = false;
  private Thread worker = null;
  private SSLSocket sock = null;

  @Override public IBinder onBind(Intent it) { return null; }

  @Override public void onCreate() {
    super.onCreate();
    running = true;
  }

  @Override public int onStartCommand(Intent it, int flags, int startId) {
    String token = it == null ? null : it.getStringExtra("token");
    if (token == null || token.isEmpty()) { stopSelf(); return START_NOT_STICKY; }
    startForegroundSafe();
    startWorker(token);
    return START_STICKY;
  }

  private void startForegroundSafe() {
    NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
    if (Build.VERSION.SDK_INT >= 26) {
      NotificationChannel ch = new NotificationChannel(CH_FOREGROUND, "后台收消息", NotificationManager.IMPORTANCE_MIN);
      ch.setShowBadge(false);
      nm.createNotificationChannel(ch);
      NotificationChannel mch = new NotificationChannel(CH_MSG, "新消息", NotificationManager.IMPORTANCE_DEFAULT);
      mch.setShowBadge(true);
      nm.createNotificationChannel(mch);
    }
    Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CH_FOREGROUND) : new Notification.Builder(this);
    b.setContentTitle("AI星球").setContentText("正在后台接收消息").setSmallIcon(R.mipmap.ic_launcher).setOngoing(true);
    Notification n = b.build();
    if (Build.VERSION.SDK_INT >= 29) {
      startForeground(ID_FOREGROUND, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
    } else {
      startForeground(ID_FOREGROUND, n);
    }
  }

  private void startWorker(final String token) {
    if (worker != null && worker.isAlive()) return;
    worker = new Thread(new Runnable() {
      @Override public void run() {
        int backoff = 1;
        while (running) {
          try {
            connectAndPump(token);
            backoff = 1;
          } catch (Exception e) {
            // 断线：指数退避，最长 30 秒
          }
          if (!running) break;
          try { Thread.sleep(Math.min(30000, 1000L * backoff)); } catch (InterruptedException ie) { break; }
          backoff = Math.min(backoff * 2, 30);
        }
      }
    }, "aistar-ws");
    worker.setDaemon(true);
    worker.start();
  }

  private void connectAndPump(String token) throws Exception {
    SSLSocketFactory f = pinnedFactory();
    SSLSocket s = (SSLSocket) f.createSocket(HOST, PORT);
    sock = s;
    s.setSoTimeout(40000);
    s.startHandshake();

    String key = wsKey();
    String req = "GET /ws?token=" + token + " HTTP/1.1\r\n"
        + "Host: " + HOST + "\r\n"
        + "Upgrade: websocket\r\n"
        + "Connection: Upgrade\r\n"
        + "Sec-WebSocket-Key: " + key + "\r\n"
        + "Sec-WebSocket-Version: 13\r\n\r\n";
    OutputStream out = s.getOutputStream();
    out.write(req.getBytes(StandardCharsets.US_ASCII));
    out.flush();

    InputStream in = s.getInputStream();
    String head = readHead(in);
    if (head == null || head.indexOf(" 101 ") < 0) throw new Exception("no 101");

    byte[] buf = new byte[8192];
    int need = 0;
    while (running) {
      int n;
      try {
        n = in.read(buf, need, buf.length - need);
      } catch (SocketTimeoutException te) {
        out.write(frame(0x9, new byte[0]));
        out.flush();
        continue;
      }
      if (n < 0) break;
      need += n;
      int used = parseFrames(buf, need, out);
      if (used > 0) {
        System.arraycopy(buf, used, buf, 0, need - used);
        need -= used;
      }
    }
    try { s.close(); } catch (Exception e) { }
    sock = null;
  }

  // 返回吃掉多少字节；不足一帧返回 0
  private int parseFrames(byte[] b, int len, OutputStream out) {
    int off = 0;
    for (;;) {
      if (len - off < 2) return off;
      int op = b[off] & 0x0f;
      boolean masked = (b[off + 1] & 0x80) != 0;
      long plen = b[off + 1] & 0x7f;
      int p = off + 2;
      if (plen == 126) { if (len - p < 2) return off; plen = ((b[p] & 0xff) << 8) | (b[p + 1] & 0xff); p += 2; }
      else if (plen == 127) {
        if (len - p < 8) return off;
        plen = 0;
        for (int i = 0; i < 8; i++) plen = (plen << 8) | (b[p + i] & 0xff);
        p += 8;
      }
      int mlen = masked ? 4 : 0;
      if (len - p < mlen + plen) return off;
      byte[] data = new byte[(int) plen];
      for (int i = 0; i < plen; i++) {
        byte v = b[p + mlen + i];
        if (masked) v ^= b[p + (i % 4)];
        data[i] = v;
      }
      off = p + mlen + (int) plen;
      if (op == 0x1) {
        String txt = new String(data, StandardCharsets.UTF_8);
        onText(txt);
      } else if (op == 0x9) {
        try { out.write(frame(0xA, data)); out.flush(); } catch (Exception e) { }
      } else if (op == 0x8) {
        return off;
      }
    }
  }

  private void onText(String txt) {
    boolean msg = txt.indexOf("\"type\":\"msg\"") >= 0;
    boolean remind = txt.indexOf("\"type\":\"remind\"") >= 0;
    boolean proactive = txt.indexOf("\"type\":\"proactive\"") >= 0;
    if (!msg && !remind && !proactive) return;
    if (MainActivity.visible) return;   // 应用在前台时页面自己会刷，不用打扰
    if (remind) { notifyMsg("提醒：" + preview(txt)); return; }
    if (proactive) { notifyMsg("你的 AI 想跟你说一句：" + preview(txt)); return; }
    notifyMsg(preview(txt));
  }

  private String preview(String txt) {
    int i = txt.indexOf("\"text\":\"");
    if (i < 0) return "你有一条新消息";
    i += 8;
    StringBuilder sb = new StringBuilder();
    for (int j = i; j < txt.length() && sb.length() < 60; j++) {
      char c = txt.charAt(j);
      if (c == '\\') { j++; continue; }
      if (c == '"') break;
      sb.append(c);
    }
    String s = sb.toString().trim();
    return s.isEmpty() ? "你有一条新消息" : s;
  }

  private void notifyMsg(String text) {
    NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
    Intent it = new Intent(this, MainActivity.class);
    it.setData(android.net.Uri.parse("aistar://open"));
    it.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
    PendingIntent pi = PendingIntent.getActivity(this, 1, it,
        PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0));
    Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CH_MSG) : new Notification.Builder(this);
    b.setContentTitle("AI星球").setContentText(text).setSmallIcon(R.mipmap.ic_launcher)
        .setAutoCancel(true).setContentIntent(pi);
    // 固定 id：连着来几条只更新同一条通知，不刷屏
    nm.notify(1002, b.build());
  }

  private static String readHead(InputStream in) throws Exception {
    java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
    int c, st = 0;
    while ((c = in.read()) >= 0) {
      bo.write(c);
      if (st == 0 && c == '\r') st = 1;
      else if (st == 1 && c == '\n') st = 2;
      else if (st == 2 && c == '\r') st = 3;
      else if (st == 3 && c == '\n') break;
      else st = 0;
      if (bo.size() > 16384) return null;
    }
    return new String(bo.toByteArray(), StandardCharsets.ISO_8859_1);
  }

  private static String wsKey() {
    byte[] r = new byte[16];
    new SecureRandom().nextBytes(r);
    return Base64.encodeToString(r, Base64.NO_WRAP);
  }

  private static byte[] frame(int op, byte[] payload) {
    int len = payload.length;
    int hlen = len < 126 ? 2 : (len < 65536 ? 4 : 10);
    byte[] out = new byte[hlen + 4 + len];
    out[0] = (byte) (0x80 | op);
    if (len < 126) { out[1] = (byte) (0x80 | len); }
    else if (len < 65536) { out[1] = (byte) (0x80 | 126); out[2] = (byte) (len >> 8); out[3] = (byte) len; }
    else {
      out[1] = (byte) (0x80 | 127);
      long l = len;
      for (int i = 0; i < 8; i++) out[2 + i] = (byte) (l >> (8 * (7 - i)));
    }
    byte[] mask = new byte[4];
    new SecureRandom().nextBytes(mask);
    System.arraycopy(mask, 0, out, hlen, 4);
    for (int i = 0; i < len; i++) out[hlen + 4 + i] = (byte) (payload[i] ^ mask[i % 4]);
    return out;
  }

  private SSLSocketFactory pinnedFactory() throws Exception {
    // 自签证书（CN=aistar，SAN 是 IP）：用打包进 res/raw/aistar.pem 的那张做信任锚，不做主机名校验
    CertificateFactory cf = CertificateFactory.getInstance("X.509");
    InputStream caIn = getResources().openRawResource(R.raw.aistar);
    X509Certificate ca = (X509Certificate) cf.generateCertificate(caIn);
    caIn.close();
    KeyStore ks = KeyStore.getInstance(KeyStore.getDefaultType());
    ks.load(null, null);
    ks.setCertificateEntry("aistar", ca);
    TrustManagerFactory tmf = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
    tmf.init(ks);
    SSLContext ctx = SSLContext.getInstance("TLS");
    ctx.init(null, tmf.getTrustManagers(), null);
    return ctx.getSocketFactory();
  }

  @Override public void onDestroy() {
    running = false;
    try { if (sock != null) sock.close(); } catch (Exception e) { }
    if (worker != null) worker.interrupt();
    super.onDestroy();
  }
}

