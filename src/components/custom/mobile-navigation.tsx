import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ChevronDown, Menu, X } from 'lucide-react';
import { Icon } from '@/assets/icons/icon';
import type { IconType } from '@/assets/icons/type';
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { getRoutePrefetchHandlers } from '@/router/route-prefetch';
import { NAV_AREAS, type AreaId, type NavArea } from './nav-areas';
import { useAreaNav } from './use-area-nav';

function MobileArea({ area, activeArea, onNavigate }: {
  area: NavArea;
  activeArea: AreaId;
  onNavigate: () => void;
}) {
  // Reuse the desktop rail's permission checks and view links, including
  // query-based views and account-specific routes such as Agent Activity.
  const { topItems, bottomItems, railTop, railBottom } = useAreaNav(area.id);
  const { pathname, search } = useLocation();
  const permitted = [...topItems, ...bottomItems].some(item => area.items.includes(item.name));
  if (!permitted) return null;

  const entries = [...railTop, ...railBottom];
  const currentView = new URLSearchParams(search).get('view');
  const links = entries.map((item, index) => {
    const [path, query] = item.link.split('?');
    const targetView = new URLSearchParams(query).get('view');
    const active = (pathname === path || pathname.startsWith(`${path}/`)) &&
      (!targetView || targetView === currentView || (!currentView && index === 0));
    const enabled = !('enabled' in item) || item.enabled !== false;
    const label = entries.length === 1 ? area.label : item.name;
    if (!enabled) return (
      <span key={item.link} className="mcm-mobile-nav-link" aria-disabled="true">
        <Icon name={item.icon as IconType} className="h-5 w-5 shrink-0" />
        <span>{label}</span>
      </span>
    );
    return (
      <Link key={item.link} to={item.link} className="mcm-mobile-nav-link"
        aria-current={active ? 'page' : undefined}
        {...getRoutePrefetchHandlers(item.link)} onClick={onNavigate}>
        <Icon name={item.icon as IconType} className="h-5 w-5 shrink-0" />
        <span>{label}</span>
      </Link>
    );
  });

  if (entries.length === 1) return <div className="mcm-mobile-nav-group">{links}</div>;
  return (
    <details className="mcm-mobile-nav-group" open={area.id === activeArea}>
      <summary>
        <Icon name={area.icon as IconType} className="h-5 w-5 shrink-0" />
        <span>{area.label}</span>
        <ChevronDown className="mcm-mobile-nav-chevron h-4 w-4" />
      </summary>
      <div className="mcm-mobile-nav-children">{links}</div>
    </details>
  );
}

export default function MobileNavigation() {
  const [open, setOpen] = useState(false);
  const { pathname, search } = useLocation();
  const { currentArea } = useAreaNav();
  useEffect(() => { setOpen(false); }, [pathname, search]);
  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 1024px)');
    const closeOnDesktop = () => { if (desktop.matches) setOpen(false); };
    desktop.addEventListener('change', closeOnDesktop);
    return () => desktop.removeEventListener('change', closeOnDesktop);
  }, []);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button type="button" className="mcm-mobile-menu-trigger md:hidden" aria-label="Open navigation menu">
          <Menu className="h-5 w-5" /><span>Menu</span>
        </button>
      </DialogTrigger>
      <DialogContent className="mcm-mobile-navigation" showCloseButton={false} aria-describedby={undefined}>
        <div className="mcm-mobile-nav-heading">
          <DialogTitle>Navigation</DialogTitle>
          <DialogClose className="mcm-mobile-nav-close" aria-label="Close navigation menu">
            <X className="h-5 w-5" />
          </DialogClose>
        </div>
        <nav aria-label="Primary navigation" className="mcm-mobile-nav-scroll">
          {NAV_AREAS.map(area => <MobileArea key={`${area.id}:${pathname}:${search}`}
            area={area} activeArea={currentArea} onNavigate={() => setOpen(false)} />)}
        </nav>
      </DialogContent>
    </Dialog>
  );
}
