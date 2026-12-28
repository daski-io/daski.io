export function Hero({ chainName }: { chainName: string }) {
  return (
    <section className="hero hero-wide">
      <h1>AI agents can now buy <span className="hl">real services.</span></h1>
      <p>Your agent pays from its wallet in USDC on {chainName}. You approve quotes by default.</p>
    </section>
  );
}
