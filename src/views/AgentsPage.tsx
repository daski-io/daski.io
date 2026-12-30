/** The steps of a purchase; the page adds the command below them. */
export function AgentsPage({ chainName }: { chainName: string }) {
  return (
    <>
      <section className="hero">
        <h1>Tell your agent what you need. <span className="hl hl-line">It does the buying.</span></h1>
        <p>Works with Claude Code, OpenAI Codex and any agent that supports MCP.</p>
      </section>
      <ol className="steps">
        <li>
          <h2>Give your agent the command</h2>
          <p className="body">Copy it from any service page, or use the one below.</p>
        </li>
        <li>
          <h2>Set up a wallet, the first time only</h2>
          <p className="body">
            Your agent pays in USDC, a digital dollar, on a network called {chainName}. Use a wallet you
            already have, or let your agent set up a Circle wallet that you own through your email.
          </p>
        </li>
        <li>
          <h2>Approve the quote</h2>
          <p className="body">
            You see the seller, the price and the terms. By default, your agent waits for your
            approval before it pays. You can also set a <a href="/skills/wallets.md">spending allowance</a>.
          </p>
          <p className="body">
            If you&apos;re short, your agent tells you how much USDC to add to your wallet on {chainName}.
          </p>
        </li>
        <li>
          <h2>Get what you bought</h2>
          <p className="body">
            Your agent follows the order and collects the delivery. If something goes wrong, it
            can <a href="/help">contact the seller</a>.
          </p>
        </li>
      </ol>
    </>
  );
}
