import { useEffect, useState } from 'react';
import { LoginScreen } from './components/auth/LoginScreen';
import { isReal } from './services/real';
import { ArchitectureBlueprintView } from './components/architecture/ArchitectureBlueprintView';
import { ChatWorkspace } from './components/chat/ChatWorkspace';
import { ComplianceView } from './components/compliance/ComplianceView';
import { ContactsView } from './components/contacts/ContactsView';
import { CommandPalette } from './components/desktop/CommandPalette';
import { DesktopLauncherModal } from './components/desktop/DesktopLauncherModal';
import { NavRail } from './components/layout/NavRail';
import { MemoryVaultView } from './components/memory/MemoryVaultView';
import { AistarProvider, useAistarStore } from './store/useAistarStore';
import { NavSection } from './types/aistar';

const NAV_SHORTCUT_ORDER: NavSection[] = [
  'chat',
  'contacts',
  'memory',
  'compliance',
  'architecture',
];

function AistarShell() {
  const { state, dispatch } = useAistarStore();
  const [commandOpen, setCommandOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [launcherOpen, setLauncherOpen] = useState(false);

  useEffect(() => {
    const handleGlobalKeys = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShortcutsOpen(false);
        setLauncherOpen(false);
        setCommandOpen((v) => !v);
      } else if (mod && e.key === '/') {
        e.preventDefault();
        setCommandOpen(false);
        setLauncherOpen(false);
        setShortcutsOpen((v) => !v);
      } else if (e.altKey && !mod && e.key >= '1' && e.key <= '5') {
        const target = NAV_SHORTCUT_ORDER[Number(e.key) - 1];
        if (target) {
          e.preventDefault();
          dispatch({ type: 'SET_NAV', nav: target });
        }
      }
    };
    window.addEventListener('keydown', handleGlobalKeys);
    return () => window.removeEventListener('keydown', handleGlobalKeys);
  }, [dispatch]);

  return (
    <div className="h-[100dvh] w-full flex overflow-hidden bg-[var(--bg)] text-[var(--text-primary)] theme-transition">
      <NavRail
        onOpenCommand={() => setCommandOpen(true)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        onOpenLauncher={() => setLauncherOpen(true)}
      />
      {state.activeNav === 'chat' && (
        <ChatWorkspace onOpenLauncher={() => setLauncherOpen(true)} />
      )}
      {state.activeNav === 'contacts' && <ContactsView />}
      {state.activeNav === 'memory' && <MemoryVaultView />}
      {state.activeNav === 'compliance' && <ComplianceView />}
      {state.activeNav === 'architecture' && (
        <ArchitectureBlueprintView onOpenLauncher={() => setLauncherOpen(true)} />
      )}
      <CommandPalette
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        shortcutsOpen={shortcutsOpen}
        onCloseShortcuts={() => setShortcutsOpen(false)}
        onOpenLauncher={() => setLauncherOpen(true)}
      />
      <DesktopLauncherModal open={launcherOpen} onClose={() => setLauncherOpen(false)} />
    </div>
  );
}

export default function App() {
  const [authed, setAuthed] = useState(isReal());
  if (!authed) return <LoginScreen onDone={() => setAuthed(true)} />;
  return (
    <AistarProvider onLogout={() => setAuthed(false)}>
      <AistarShell />
    </AistarProvider>
  );
}
