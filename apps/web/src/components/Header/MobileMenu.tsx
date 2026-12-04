'use client';

import Link from 'next/link';
import { useState } from 'react';
import AccountLinks from './AccountLinks';

type NavItem = { href: string; label: string };

type MobileMenuProps = {
  items: NavItem[];
  openLabel: string;
  closeLabel: string;
};

export default function MobileMenu({
  items,
  openLabel,
  closeLabel,
}: MobileMenuProps) {
  const [open, setOpen] = useState(false);

  return (
    <div className="lg:hidden">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="mobile-menu"
        onClick={() => setOpen((value) => !value)}
        className="inline-flex size-11 items-center justify-center rounded-control text-ink hover:bg-accent"
      >
        <span className="sr-only">{open ? closeLabel : openLabel}</span>
        <svg
          className="h-6 w-6"
          fill="none"
          viewBox="0 0 24 24"
          strokeWidth={2}
          stroke="currentColor"
          aria-hidden="true"
        >
          {open ? (
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          ) : (
            <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
          )}
        </svg>
      </button>

      {open && (
        <div
          id="mobile-menu"
          className="absolute inset-x-0 top-full z-50 border-b border-divider bg-canvas px-4 py-4 shadow-overlay sm:px-6"
        >
          <div className="space-y-1">
            {items.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setOpen(false)}
                className="flex min-h-11 items-center rounded-control px-3 text-base font-semibold text-ink hover:bg-accent"
              >
                {item.label}
              </Link>
            ))}
          </div>
          <div className="mt-4 space-y-2 border-t border-divider pt-4" onClick={() => setOpen(false)}>
            <AccountLinks variant="mobile" />
          </div>
        </div>
      )}
    </div>
  );
}
