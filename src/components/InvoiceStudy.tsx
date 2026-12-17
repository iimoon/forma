/* Editorial illustration only. Never used as invoice preview or export. */
export function InvoiceStudy({ compact = false }: { compact?: boolean }) {
  return <div className={`invoice-study ${compact ? 'compact-study' : ''}`} aria-hidden="true">
    <div className="study-paper-back"/>
    <div className="study-paper">
      <div className="study-topline"><span className="study-mark">n.</span><span>INVOICE<br/>NO. 0042</span></div>
      <div className="study-title">Studio<br/><i>North.</i></div>
      <div className="study-caption">INDEPENDENT DESIGN & ART DIRECTION</div>
      <div className="study-client"><span>PREPARED FOR</span><p>The Good Company</p></div>
      <div className="study-table"><div><span>DESCRIPTION</span><span>AMOUNT</span></div><div><span>Creative direction</span><span>$850.00</span></div><div><span>Visual identity</span><span>$1,200.00</span></div><div><span>Design guidelines</span><span>$450.00</span></div></div>
      <div className="study-total"><span>TOTAL DUE</span><strong>$2,500.00</strong></div>
      <div className="study-bottom"><span>Thank you for creating with us.</span><span>01 / 01</span></div>
    </div>
  </div>
}
