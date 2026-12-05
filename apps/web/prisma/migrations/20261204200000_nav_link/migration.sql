-- T1206: sidebar links come from this table and are queried by the user's type (owner decision 2026-12-04).
-- To add a link, insert a row (label via an es-PR i18n key, icon from the allow-list in
-- apps/web/src/components/Layout/nav-icons.ts). Links are navigation only: every page keeps its own authorization.

-- CreateEnum
CREATE TYPE "NavAudience" AS ENUM ('OWNER', 'EMPLOYEE', 'WORKER', 'ANY');

-- CreateEnum
CREATE TYPE "NavScope" AS ENUM ('GLOBAL', 'RESTAURANT');

-- CreateTable
CREATE TABLE "nav_link" (
    "id" TEXT NOT NULL,
    "audience" "NavAudience" NOT NULL,
    "scope" "NavScope" NOT NULL DEFAULT 'GLOBAL',
    "label_key" TEXT NOT NULL,
    "href" TEXT NOT NULL,
    "icon" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "feature_flag" TEXT,
    "owner_only" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "nav_link_pkey" PRIMARY KEY ("id"),
    -- Internal paths only: starts with one "/", never "//", a scheme or a backslash.
    CONSTRAINT "nav_link_href_internal" CHECK (
        left("href", 1) = '/' AND left("href", 2) <> '//' AND strpos("href", '\') = 0 AND strpos("href", '://') = 0
    ),
    -- Restaurant links carry the placeholder; global links never do.
    CONSTRAINT "nav_link_restaurant_placeholder" CHECK (("scope" = 'RESTAURANT') = (strpos("href", '{restaurantId}') > 0)),
    -- Only owner/manager links are per restaurant.
    CONSTRAINT "nav_link_restaurant_owner" CHECK ("scope" = 'GLOBAL' OR "audience" = 'OWNER'),
    -- An i18n key path (e.g. nav.links.schedule), never free text.
    CONSTRAINT "nav_link_label_key_format" CHECK ("label_key" ~ '^[a-z][A-Za-z0-9]*(\.[a-z][A-Za-z0-9]*)+$'),
    -- A lucide-react component name; the app also checks it against its allow-list.
    CONSTRAINT "nav_link_icon_format" CHECK ("icon" ~ '^[A-Z][A-Za-z0-9]*$'),
    CONSTRAINT "nav_link_sort_order_nonnegative" CHECK ("sort_order" >= 0),
    -- owner_only narrows an OWNER link to OWNER memberships (pages guarded by requireOwner).
    CONSTRAINT "nav_link_owner_only_audience" CHECK (NOT "owner_only" OR "audience" = 'OWNER')
);

-- CreateIndex
CREATE UNIQUE INDEX "nav_link_audience_href_key" ON "nav_link"("audience", "href");

-- Default links (deploy-safe: part of the migration, no seed dependency; ON CONFLICT keeps a re-run harmless).
INSERT INTO "nav_link" ("id", "audience", "scope", "label_key", "href", "icon", "sort_order", "feature_flag", "owner_only") VALUES
    ('any-restaurants',     'ANY',      'GLOBAL',     'nav.links.restaurants',   '/restaurants',                      'Store',         10,  NULL,                    false),
    ('owner-billing',       'OWNER',    'GLOBAL',     'nav.links.billing',       '/billing',                          'Receipt',       20,  'SUBSCRIPTION_REQUIRED', true),
    ('any-notifications',   'ANY',      'GLOBAL',     'nav.links.notifications', '/me/notifications',                 'Bell',          900, NULL,                    false),
    ('owner-schedule',      'OWNER',    'RESTAURANT', 'nav.links.schedule',      '/schedule/{restaurantId}',          'CalendarDays',  100, NULL,                    false),
    ('owner-team',          'OWNER',    'RESTAURANT', 'nav.links.team',          '/team/{restaurantId}',              'Users',         110, NULL,                    true),
    ('owner-fill-gaps',     'OWNER',    'RESTAURANT', 'nav.links.fillGaps',      '/schedule/{restaurantId}/gaps',     'CalendarPlus',  120, NULL,                    false),
    ('owner-find-staff',    'OWNER',    'RESTAURANT', 'nav.links.findStaff',     '/find-staff/{restaurantId}',        'Search',        130, NULL,                    false),
    ('owner-payments',      'OWNER',    'RESTAURANT', 'nav.links.payments',      '/payments/{restaurantId}',          'Wallet',        140, NULL,                    false),
    ('owner-settings',      'OWNER',    'RESTAURANT', 'nav.links.settings',      '/restaurants/{restaurantId}/settings', 'Settings',   150, NULL,                    true),
    ('employee-shifts',     'EMPLOYEE', 'GLOBAL',     'nav.links.myShifts',      '/me/shifts',                        'CalendarCheck', 200, NULL,                    false),
    ('employee-availability','EMPLOYEE','GLOBAL',     'nav.links.availability',  '/me/availability',                  'CalendarClock', 210, NULL,                    false),
    ('employee-calendar',   'EMPLOYEE', 'GLOBAL',     'nav.links.calendar',      '/me/calendar',                      'Calendar',      220, NULL,                    false),
    ('employee-hours',      'EMPLOYEE', 'GLOBAL',     'nav.links.hours',         '/me/hours',                         'Clock',         250, NULL,                    false),
    ('employee-profile',    'EMPLOYEE', 'GLOBAL',     'nav.links.profile',       '/me/profile',                       'UserRound',     260, NULL,                    false),
    ('worker-shifts',       'WORKER',   'GLOBAL',     'nav.links.myShifts',      '/me/shifts',                        'CalendarCheck', 200, NULL,                    false),
    ('worker-availability', 'WORKER',   'GLOBAL',     'nav.links.availability',  '/me/availability',                  'CalendarClock', 210, NULL,                    false),
    ('worker-calendar',     'WORKER',   'GLOBAL',     'nav.links.calendar',      '/me/calendar',                      'Calendar',      220, NULL,                    false),
    ('worker-for-you',      'WORKER',   'GLOBAL',     'nav.links.forYou',        '/for-you',                          'Sparkles',      230, NULL,                    false),
    ('worker-applications', 'WORKER',   'GLOBAL',     'nav.links.applications',  '/applications',                     'Inbox',         240, NULL,                    false),
    ('worker-profile',      'WORKER',   'GLOBAL',     'nav.links.profile',       '/me/profile',                       'UserRound',     260, NULL,                    false),
    ('worker-earnings',     'WORKER',   'GLOBAL',     'nav.links.earnings',      '/earnings',                         'HandCoins',     270, NULL,                    false)
ON CONFLICT ("id") DO NOTHING;
