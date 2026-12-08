'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Bell,
  Compass,
  FolderHeart,
  Home,
  Luggage,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Receipt,
  Search,
  Settings,
  Sparkles,
  X,
} from 'lucide-react';
import ThemeToggle from './ThemeToggle';
import type { PublicUser } from './types';

export type ShellSection =
  | 'home'
  | 'explore'
  | 'trips'
  | 'expenses'
  | 'tripmate'
  | 'memories'
  | 'settings';

export interface SearchableItem {
  id: string;
  label: string;
  sublabel: string;
  kind: 'Trip' | 'Destination' | 'Expense' | 'Member';
  onSelect: () => void;
}

interface AppShellProps {
  activeSection: ShellSection;
  onSelectSection: (section: ShellSection) => void;
  user: PublicUser | null;
  searchItems?: SearchableItem[];
  unreadAlertsCount?: number;
  onOpenNotifications?: () => void;
  onOpenCreateTrip?: () => void;
  contextAction?: React.ReactNode;
  tripBannerTitle?: string;
  children: React.ReactNode;
}

const NAV_ITEMS: { id: ShellSection; label: string; icon: React.ReactNode; isAi?: boolean }[] = [
  { id: 'home', label: 'Home', icon: <Home size={18} /> },
  { id: 'explore', label: 'Explore', icon: <Compass size={18} /> },
  { id: 'trips', label: 'My Trips', icon: <Luggage size={18} /> },
  { id: 'expenses', label: 'Expenses', icon: <Receipt size={18} /> },
  { id: 'tripmate', label: 'TripMate', icon: <Sparkles size={18} />, isAi: true },
  { id: 'memories', label: 'Memories', icon: <FolderHeart size={18} /> },
  { id: 'settings', label: 'Settings', icon: <Settings size={18} /> },
];

export default function AppShell({
  activeSection,
  onSelectSection,
  user,
  searchItems = [],
  unreadAlertsCount = 0,
  onOpenNotifications,
  onOpenCreateTrip,
  contextAction,
  tripBannerTitle,
  children,
}: AppShellProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);

  const matchingResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return searchItems
      .filter(
        (item) =>
          item.label.toLowerCase().includes(q) ||
          item.sublabel.toLowerCase().includes(q) ||
          item.kind.toLowerCase().includes(q),
      )
      .slice(0, 7);
  }, [searchQuery, searchItems]);

  const renderSidebarBody = (isMobileDrawer = false) => (
    <>
      <div className="stack" style={{ gap: 18 }}>
        <div className="between" style={{ gap: 8 }}>
          <Link href="/" className="brand" style={{ overflow: 'hidden' }}>
            <span className="brand-mark">
              <Compass size={19} />
            </span>
            {(!collapsed || isMobileDrawer) && (
              <div style={{ lineHeight: 1.15 }}>
                <div>TripSplit</div>
                <div className="soft" style={{ fontSize: '0.67rem', fontWeight: 500 }}>
                  Shared Adventures
                </div>
              </div>
            )}
          </Link>

          {!isMobileDrawer ? (
            <button
              type="button"
              className="btn btn-sm"
              style={{ padding: '5px 7px' }}
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              onClick={() => setCollapsed((v) => !v)}
            >
              {collapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setMobileMenuOpen(false)}
            >
              <X size={15} />
            </button>
          )}
        </div>

        <nav className="stack" style={{ gap: 5 }} aria-label="Main navigation">
          {NAV_ITEMS.map((item) => {
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`sidebar-nav-item ${active ? 'active' : ''} ${
                  item.isAi && !active ? 'tripmate' : ''
                }`}
                style={{
                  justifyContent: collapsed && !isMobileDrawer ? 'center' : 'flex-start',
                }}
                title={collapsed && !isMobileDrawer ? item.label : undefined}
                onClick={() => {
                  onSelectSection(item.id);
                  if (isMobileDrawer) setMobileMenuOpen(false);
                }}
              >
                {item.icon}
                {(!collapsed || isMobileDrawer) && <span>{item.label}</span>}
              </button>
            );
          })}
        </nav>
      </div>

      {(!collapsed || isMobileDrawer) && (
        <div
          style={{
            padding: 12,
            borderRadius: 14,
            background: 'var(--ai-card-gradient)',
            border: '1px solid var(--primary-border)',
            fontSize: '0.78rem',
          }}
        >
          <div style={{ fontWeight: 700, color: 'var(--primary)', marginBottom: 3 }}>
            Travel first, math later
          </div>
          <div className="muted" style={{ fontSize: '0.73rem', lineHeight: 1.4 }}>
            Every journey. Every expense. One shared adventure.
          </div>
        </div>
      )}
    </>
  );

  return (
    <div className="app-shell">
      {/* Desktop Persistent Collapsible Left Sidebar */}
      <aside className={`app-sidebar ${collapsed ? 'collapsed' : ''}`}>
        {renderSidebarBody(false)}
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div
          className="app-sidebar-mobile-drawer"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div
            className="app-sidebar-mobile-panel"
            onClick={(e) => e.stopPropagation()}
          >
            {renderSidebarBody(true)}
          </div>
        </div>
      )}

      {/* Main Content Area + Top Bar */}
      <div className="app-main">
        <header className="topbar">
          <div
            style={{
              maxWidth: 1240,
              margin: '0 auto',
              padding: '10px 20px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
            }}
          >
            <div className="row" style={{ gap: 10, flex: 1, minWidth: 220 }}>
              <button
                type="button"
                className="btn btn-sm mobile-menu-trigger"
                aria-label="Open menu"
                onClick={() => setMobileMenuOpen(true)}
              >
                <Menu size={16} />
              </button>

              {tripBannerTitle ? (
                <div style={{ fontWeight: 700, fontSize: '0.96rem' }}>
                  {tripBannerTitle}
                </div>
              ) : null}

              <div style={{ position: 'relative', flex: 1, maxWidth: 420 }}>
                <Search
                  size={15}
                  style={{
                    position: 'absolute',
                    left: 11,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--text-soft)',
                    pointerEvents: 'none',
                  }}
                />
                <input
                  className="input"
                  style={{
                    paddingLeft: 34,
                    paddingTop: 7,
                    paddingBottom: 7,
                    borderRadius: 999,
                    background: 'var(--surface)',
                    fontSize: '0.85rem',
                  }}
                  placeholder="Search trips, destinations, expenses, members..."
                  value={searchQuery}
                  onFocus={() => setSearchFocused(true)}
                  onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />

                {searchFocused && searchQuery.trim() && (
                  <div
                    className="card"
                    style={{
                      position: 'absolute',
                      top: '112%',
                      left: 0,
                      right: 0,
                      padding: 8,
                      zIndex: 50,
                      maxHeight: 280,
                      overflowY: 'auto',
                    }}
                  >
                    {matchingResults.length === 0 ? (
                      <div className="muted" style={{ padding: 8, fontSize: '0.82rem' }}>
                        No matches for &ldquo;{searchQuery}&rdquo;
                      </div>
                    ) : (
                      <div className="stack" style={{ gap: 4 }}>
                        {matchingResults.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            className="sidebar-nav-item"
                            style={{ padding: '7px 10px', justifyContent: 'space-between' }}
                            onMouseDown={() => {
                              item.onSelect();
                              setSearchQuery('');
                              setSearchFocused(false);
                            }}
                          >
                            <div>
                              <div style={{ fontWeight: 700, fontSize: '0.84rem' }}>
                                {item.label}
                              </div>
                              <div className="soft" style={{ fontSize: '0.73rem' }}>
                                {item.sublabel}
                              </div>
                            </div>
                            <span className="badge badge-primary" style={{ fontSize: '0.68rem' }}>
                              {item.kind}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="row" style={{ gap: 8 }}>
              {contextAction}
              {onOpenCreateTrip && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={onOpenCreateTrip}
                >
                  <Plus size={14} /> Plan Trip
                </button>
              )}
              {onOpenNotifications && (
                <button
                  type="button"
                  className="btn btn-sm"
                  aria-label="Open notifications"
                  onClick={onOpenNotifications}
                >
                  <Bell size={15} />
                  {unreadAlertsCount > 0 && (
                    <span
                      style={{
                        background: 'var(--sunset-strong)',
                        color: '#fff',
                        borderRadius: 999,
                        padding: '0 6px',
                        fontSize: '0.7rem',
                        fontWeight: 800,
                      }}
                    >
                      {unreadAlertsCount}
                    </span>
                  )}
                </button>
              )}
              <ThemeToggle />
              {user && (
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ borderRadius: 999, padding: '4px 10px' }}
                  onClick={() => onSelectSection('settings')}
                  title="Profile & Settings"
                >
                  {user.avatarUrl ? (
                    <img
                      src={user.avatarUrl}
                      alt={user.name}
                      style={{ width: 22, height: 22, borderRadius: '50%', objectFit: 'cover' }}
                    />
                  ) : (
                    <span
                      style={{
                        width: 22,
                        height: 22,
                        borderRadius: '50%',
                        background: 'var(--primary-soft)',
                        color: 'var(--primary)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '0.72rem',
                        fontWeight: 800,
                      }}
                    >
                      {user.name[0]?.toUpperCase() ?? 'T'}
                    </span>
                  )}
                  <span style={{ fontSize: '0.82rem' }}>{user.name.split(' ')[0]}</span>
                </button>
              )}
            </div>
          </div>
        </header>

        <div style={{ flex: 1, maxWidth: 1240, width: '100%', margin: '0 auto', padding: '22px 20px 80px' }}>
          {children}
        </div>
      </div>
    </div>
  );
}
