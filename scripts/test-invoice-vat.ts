import { splitGrossToNetVat, eurosToCents } from '../src/lib/invoices/vat';

function assertClose(a: number, b: number, label: string) {
  if (Math.abs(a - b) > 0.02) {
    throw new Error(`${label}: expected ${b}, got ${a}`);
  }
}

const { net, vat } = splitGrossToNetVat(25);
assertClose(net, 21.01, 'net@25');
assertClose(vat, 3.99, 'vat@25');
assertClose(eurosToCents(10.5), 1050, 'cents');

console.log('invoice vat tests OK');