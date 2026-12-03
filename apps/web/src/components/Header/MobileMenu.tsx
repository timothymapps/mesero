'use client';

import Link from 'next/link';
import { useState } from 'react';

type NavItem = { href: string; label: string };

type MobileMenuProps = {
  items: NavItem[];
  loginItem: NavItem;
  openLabel: string;
  closeLabel: string;
};

export default function MobileMenu({
  items,
  loginItem,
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
        className="inline-flex items-center justify-center rounded-md p-2 text-gray-700"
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
          className="absolute inset-x-0 top-full z-50 border-b border-gray-200 bg-white px-6 py-4 shadow-lg"
        >
          <div className="space-y-2">
            {items.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setOpen(false)}
                className="block rounded-lg px-3 py-2 text-base font-semibold text-gray-900 hover:bg-gray-50"
              >
                {item.label}
              </Link>
            ))}
          </div>
          <div className="mt-4 border-t border-gray-200 pt-4">
            <Link
              href={loginItem.href}
              onClick={() => setOpen(false)}
              className="block rounded-lg px-3 py-2 text-base font-semibold text-indigo-600 hover:bg-gray-50"
            >
              {loginItem.label}
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
