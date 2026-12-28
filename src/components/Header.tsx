import { useEffect, useRef, useState } from 'react';
import { Logo } from './ui/Logo';
import { Icon } from './ui/Icon';
import { NetworkStrip, NetworkSwitch } from './NetworkControls';
import { SalesPauseBanner } from './SalesPauseBanner';
import type { NetworkView } from '../lib/chains';
import type { SalesPauseNotice } from '../lib/salesStatus';

interface NavItem {
  to: string;
  label: string;
  match?: (path: string) => boolean;
}

const ITEMS: NavItem[] = [
  { to: '/', label: 'Services', match: (p) => p === '/' || /^\/(?:service|provider)\//.test(p) },
  { to: '/agents', label: 'How to buy' },
  { to: '/providers', label: 'Sell on Daski' },
  { to: '/activity', label: 'Activity' },
  { to: '/about', label: 'About' },
];

interface HeaderProps {
  pathname: string;
  network: NetworkView;
  /** The sales pause banner while the gateway has paused sales, otherwise null. */
  salesPause?: SalesPauseNotice | null;
}

function NavLinks({ pathname }: { pathname: string }) {
  const path = pathname.replace(/\/+$/, '') || '/';
  return (
    <>
      {ITEMS.map((item) => (
        <a
          key={item.to}
          href={item.to}
          aria-current={(item.match ? item.match(path) : path === item.to) ? 'page' : undefined}
        >
          {item.label}
        </a>
      ))}
    </>
  );
}

export function Header({ pathname, network, salesPause = null }: HeaderProps) {
  const [open, setOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      menuButton.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <header className="site hd">
      <div className="wrap hd-row">
        <div className="hd-left">
          <a className="hd-logo" href="/" aria-label="Daski home"><Logo size={20} /></a>
          <nav className="hd-nav" aria-label="Main"><NavLinks pathname={pathname} /></nav>
        </div>
        <div className="hd-right">
          <NetworkSwitch network={network} pathname={pathname} />
          <button
            ref={menuButton}
            className="hd-menu"
            type="button"
            aria-label={open ? 'Close menu' : 'Open menu'}
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
          >
            <Icon name={open ? 'close' : 'menu'} size={20} />
          </button>
        </div>
      </div>
      {open && <nav className="hd-panel" aria-label="Menu"><NavLinks pathname={pathname} /></nav>}

      {/* Strips under the nav, stacked in one style: a sales pause first, then the network. */}
      {salesPause && <SalesPauseBanner notice={salesPause} />}
      <NetworkStrip network={network} />
    </header>
  );
}
