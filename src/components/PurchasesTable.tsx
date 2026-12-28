import { atomicUsdcPrice } from '../lib/displayFormat';
import { servicePath } from '../lib/api';
import { explorerTx } from '../lib/chains';
import { timeAgo, type ActivityRow } from '../lib/marketplacePresentation';

/** Purchases with their receipts. A service's own page leaves out the service column. */
export function PurchasesTable({ rows, explorerUrl, showService = true }: {
  rows: ActivityRow[];
  explorerUrl: string;
  showService?: boolean;
}) {
  const widths = showService ? ['30%', '24%', '17%', '16%', '13%'] : ['', '34%', '26%', '22%', '18%'];
  return (
    <div className="t-box">
      <table className="t t-slim">
        <thead>
          <tr>
            {showService && <th scope="col" style={{ width: widths[0] }}>Service</th>}
            <th scope="col" className={showService ? 'opt' : undefined} style={{ width: widths[1] }}>Order</th>
            <th scope="col" style={{ width: widths[2] }}>Paid</th>
            <th scope="col" style={{ width: widths[3] }}>When</th>
            <th scope="col" className="opt" style={{ width: widths[4] }}>Receipt</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.orderKey}>
              {showService && <th scope="row"><a href={servicePath(row)}>{row.serviceName}</a></th>}
              {showService ? <td className="opt">{row.skillName}</td> : <th scope="row">{row.skillName}</th>}
              <td>{atomicUsdcPrice(row.amount)} USDC</td>
              {/* The server's words and the browser's can differ by a minute. */}
              <td><time dateTime={row.timestamp} suppressHydrationWarning>{timeAgo(row.timestamp)}</time></td>
              <td className="opt">
                {row.txHash
                  ? <a href={explorerTx(explorerUrl, row.txHash)} target="_blank" rel="noreferrer">Receipt ↗</a>
                  : '–'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
