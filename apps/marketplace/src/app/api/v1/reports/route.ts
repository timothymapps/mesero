// Reports (T611): POST files a report about a worker or a restaurant. Reports are never readable through the API.
import { ReportDto } from '@mesero/contracts';
import { createReport } from '../../../../domain/reports/reports';
import { db } from '../../../../lib/db';
import { readJson, respond, route } from '../../../../lib/http';

export const dynamic = 'force-dynamic';

export const POST = route(['profile:write'], async ({ req, actor, auth }) => {
  const body = await createReport({ prisma: db(), now: () => new Date() }, { ...actor, scopes: auth.scopes }, await readJson(req));
  return respond(ReportDto, { status: 201, body });
});
