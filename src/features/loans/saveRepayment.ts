import * as loans from '@/db/queries/loans';
import * as tx from '@/db/queries/transactions';
import type { SqlDb } from '@/db/sqldb';
import type { NewTx } from '@/db/validate';
import { splitRepayment } from './loanLogic';

/** The repayment and its optional loan link, both or neither. The same ids again change nothing. */
export async function saveRepayment(db: SqlDb, row: NewTx, link: { id: string; loanId: string; outstandingMinor: number } | null, now: number): Promise<void> {
  await db.tx(async (t) => {
    await tx.insertMany(t, [row], now);
    if (link) await loans.allocate(t, { id: link.id, repaymentId: row.id, loanId: link.loanId, amountMinor: splitRepayment(row.amountMinor, link.outstandingMinor).linked }, now);
  });
}
