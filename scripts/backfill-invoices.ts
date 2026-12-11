import { backfillInvoices } from '../src/lib/invoices/service';

const limit = Number(process.argv[2] ?? 500);

backfillInvoices(limit)
  .then((r) => {
    console.log('Backfill done', r);
    process.exit(0);
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });