// Dev-only seed (docs/plan/schemas.md §1): 1 platform admin, 2 restaurants (POOLED, INDIVIDUAL),
// 1 owner each, 6 workers with verified fake phones (+1787555xxxx), memberships in every status.
// Idempotent: fixed ids + upserts. Run: `pnpm --filter @mesero/web db:seed`.
import 'dotenv/config';
import { TERMS_VERSION } from '../src/constants/legal';
import { createPrisma } from '../src/lib/db';

if (process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production') {
  throw new Error('Refusing to seed a production environment');
}
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is missing');

const prisma = createPrisma(url);
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const phone = (n: number) => `+1787555${String(n).padStart(4, '0')}`;

const users = [
  { id: id(1), name: 'Admin Plataforma', phoneNumber: phone(1), isPlatformAdmin: true },
  { id: id(2), name: 'Carmen Ortiz', phoneNumber: phone(2), isPlatformAdmin: false }, // owner, La Placita
  { id: id(3), name: 'Luis Rivera', phoneNumber: phone(3), isPlatformAdmin: false }, // owner, El Fogón
  ...['Ana Rodríguez', 'José Martínez', 'María Santiago', 'Pedro Colón', 'Sofía Torres', 'Diego Vázquez'].map(
    (name, i) => ({ id: id(10 + i), name, phoneNumber: phone(10 + i), isPlatformAdmin: false }),
  ),
];

const restaurants = [
  {
    id: id(100),
    name: 'La Placita',
    slug: 'la-placita-sj01',
    townCode: 'SAN_JUAN',
    addressLine: 'Calle Falsa 123',
    // T1500: full address and a pin (Viejo San Juan); private, shown only to staff and booked gig workers.
    addressLine2: 'Local 2',
    zipCode: '00901',
    latitude: '18.465500',
    longitude: '-66.105700',
    tipPolicy: 'POOLED' as const,
    tipNote: 'Pozo común, dividido por horas trabajadas.',
    isListed: true,
    ownerId: id(2),
  },
  {
    id: id(101),
    name: 'El Fogón',
    slug: 'el-fogon-pn01',
    townCode: 'PONCE',
    addressLine: null,
    // T1500: pin only (plaza de Ponce), no street address.
    addressLine2: null,
    zipCode: null,
    latitude: '18.011900',
    longitude: '-66.614100',
    tipPolicy: 'INDIVIDUAL' as const,
    tipNote: null,
    isListed: true,
    ownerId: id(3),
  },
];

const workers = users.slice(3);
// Every MembershipStatus appears at least once.
const staff: { worker: number; restaurant: number; status: 'INVITED' | 'PENDING' | 'ACTIVE' | 'ENDED' | 'REJECTED'; engagement: 'PERMANENT' | 'GIG' }[] = [
  { worker: 0, restaurant: 0, status: 'ACTIVE', engagement: 'PERMANENT' },
  { worker: 1, restaurant: 0, status: 'ACTIVE', engagement: 'GIG' },
  { worker: 2, restaurant: 0, status: 'PENDING', engagement: 'PERMANENT' },
  { worker: 3, restaurant: 1, status: 'INVITED', engagement: 'PERMANENT' },
  { worker: 4, restaurant: 1, status: 'ENDED', engagement: 'PERMANENT' },
  { worker: 5, restaurant: 1, status: 'REJECTED', engagement: 'GIG' },
  { worker: 0, restaurant: 1, status: 'ACTIVE', engagement: 'GIG' },
];

async function main() {
  for (const u of users) {
    const data = {
      name: u.name,
      email: `${u.phoneNumber.slice(1)}@phone.mesero.invalid`,
      emailVerified: false,
      phoneNumber: u.phoneNumber,
      phoneNumberVerified: true,
      isPlatformAdmin: u.isPlatformAdmin,
      termsVersion: TERMS_VERSION,
      termsAcceptedAt: new Date(),
    };
    await prisma.user.upsert({ where: { id: u.id }, create: { id: u.id, ...data }, update: data });
  }

  for (const r of restaurants) {
    const { ownerId, ...data } = r;
    await prisma.restaurant.upsert({ where: { id: r.id }, create: data, update: data });
    const m = { userId: ownerId, restaurantId: r.id, role: 'OWNER' as const, status: 'ACTIVE' as const, hiredAt: new Date() };
    await prisma.membership.upsert({
      where: { userId_restaurantId: { userId: ownerId, restaurantId: r.id } },
      create: m,
      update: m,
    });
  }

  for (const [i, s] of staff.entries()) {
    const userId = workers[s.worker]!.id;
    const restaurantId = restaurants[s.restaurant]!.id;
    const now = new Date();
    const m = {
      userId,
      restaurantId,
      role: 'STAFF' as const,
      status: s.status,
      engagement: s.engagement,
      hiredAt: s.status === 'ACTIVE' || s.status === 'ENDED' ? now : null,
      endedAt: s.status === 'ENDED' ? now : null,
    };
    const membership = await prisma.membership.upsert({
      where: { userId_restaurantId: { userId, restaurantId } },
      create: m,
      update: m,
    });
    if (s.status === 'ACTIVE') {
      // Hired staff: the owner may see the phone (HIRE grant, source = membership).
      const grant = { restaurantId, workerUserId: userId, reason: 'HIRE' as const, sourceId: membership.id };
      await prisma.contactGrant.upsert({ where: { id: id(1000 + i) }, create: { id: id(1000 + i), ...grant }, update: grant });
    }
  }

  const counts = {
    users: await prisma.user.count(),
    restaurants: await prisma.restaurant.count(),
    memberships: await prisma.membership.groupBy({ by: ['status'], _count: true }),
  };
  console.warn('seeded', JSON.stringify(counts));
}

main()
  .catch((e: unknown) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
