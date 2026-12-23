import { readOnly } from "@/lib/server/db";
import { VISITS_SQL, visitsHandler, type VisitsRow } from "@/lib/server/felicity";

// Visit counts for our own private site; ?now=1 for the live count alone. Everybody else gets an empty 401.
export const GET = visitsHandler(async (days) => (await readOnly<VisitsRow>(VISITS_SQL, [days]))[0]);
