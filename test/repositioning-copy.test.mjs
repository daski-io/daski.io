import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const ROOT = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, ROOT), 'utf8');

test('publishes the approved positioning on the home page and in the footer', async () => {
  const [layout, home, hero, prompt, copy, footer, header, seo] = await Promise.all([
    read('src/layouts/BaseLayout.astro'),
    read('src/pages/index.astro'),
    read('src/components/home/Hero.tsx'),
    read('src/components/AgentPromptSection.tsx'),
    read('src/components/CopyPrompt.tsx'),
    read('src/components/Footer.tsx'),
    read('src/components/Header.tsx'),
    read('src/lib/seo.ts'),
  ]);

  assert.match(seo, /Daski is a curated procurement marketplace for AI agents\. Discover, evaluate, buy, and manage domains, mailboxes, and company formation services\./);
  assert.match(hero, /AI agents can now buy <span className="hl">real services\.<\/span>/);
  assert.match(hero, /Your agent pays from its wallet in USDC on \{chainName\}\. You approve quotes by default\./);
  assert.match(home, /placement="home"/);
  assert.match(home, /Give your favorite agent this command and tell it what you need\. It will get you a quote and give you all the details before you commit\./);
  assert.match(prompt, />Hand it to your agent<\/h2>/);
  assert.match(prompt, /if \(gatewayUrl === null\) return null;/);
  assert.match(copy, /Copied ✓ · Paste into your agent chat/);
  assert.match(copy, /Your browser blocked copying\. Select the command and copy it\./);
  assert.match(footer.replace(/\s+/g, ' '), /A curated procurement marketplace for AI agents\. The economy, open to agents\./);
  assert.doesNotMatch(header, /NetworkBadge|sepolia\.basescan\.org|>\s*sandbox\s*</i);

  const retiredCopy = [layout, home, hero, footer].join('\n');
  assert.doesNotMatch(retiredCopy, /Daski is the open marketplace|No human in the loop|for agent developers · install|Marketplace infrastructure for the agent economy|daski protocol · sandbox · base sepolia · 84532/);
});

test('the header names the five sections and the footer carries the rest', async () => {
  const [header, footer] = await Promise.all([
    read('src/components/Header.tsx'),
    read('src/components/Footer.tsx'),
  ]);
  assert.deepEqual(
    [...header.matchAll(/\{ to: '([^']+)', label: '([^']+)'/g)].map(([, to, label]) => [to, label]),
    [['/', 'Services'], ['/agents', 'How to buy'], ['/providers', 'Sell on Daski'], ['/activity', 'Activity'], ['/about', 'About']],
  );
  assert.match(header, /aria-current=/);
  assert.match(header, /aria-expanded=\{open\}/);
  assert.match(header, /e\.key !== 'Escape'/);
  for (const href of ['/', '/agents', '/providers', '/activity', '/help', '/about', '/agentic-procurement-protocol-whitepaper.pdf', '/brand-assets']) {
    assert.ok(footer.includes(`<a href="${href}">`), href);
  }
  for (const label of ['GitHub', 'X', 'Discord', 'LinkedIn', 'YouTube']) assert.ok(footer.includes(`label: '${label}'`), label);
  assert.match(footer, /Font Awesome Free \(fontawesome\.com\), CC BY 4\.0/);
});

test('explains buying in four steps and shows the demo and standards on the about page', async () => {
  const [page, steps, prompt, about, demo, standards] = await Promise.all([
    read('src/pages/agents.astro'),
    read('src/views/AgentsPage.tsx'),
    read('src/components/AgentPromptSection.tsx'),
    read('src/pages/about.astro'),
    read('src/components/home/DemoBlock.tsx'),
    read('src/components/home/OpenStandards.tsx'),
  ]);
  const flatSteps = steps.replace(/\s+/g, ' ');

  assert.match(flatSteps, /Works with Claude Code, OpenAI Codex and any agent that supports MCP\./);
  assert.deepEqual([...steps.matchAll(/<h2>([^<]+)<\/h2>/g)].map(([, title]) => title), [
    'Give your agent the command',
    'Set up a wallet, the first time only',
    'Approve the quote',
    'Get what you bought',
  ]);
  assert.match(flatSteps, /By default, your agent waits for your approval before it pays\./);
  assert.match(steps, /href="\/skills\/wallets\.md"/);
  assert.match(steps, /href="\/help"/);
  assert.match(page, /placement="agents"/);
  // The prompt names the active network's website; test/network-presentation
  // asserts the exact text for each network.
  assert.match(prompt, /agentPrompt\(siteUrl, serviceName\)/);

  assert.match(about, /<DemoBlock /);
  assert.match(about, /By default, your agent asks you to approve each quote\./);
  assert.match(about, /<OpenStandards /);
  assert.match(about, /preload="none"/);
  assert.doesNotMatch(about, /\bautoplay\b/);
  assert.match(demo, /prefers-reduced-motion: reduce/);
  assert.match(demo, /idea\.info/);
  assert.match(demo, /sign and send payment/);
  assert.match(demo, /4\.99 USDC · Signed/);
  assert.match(demo, /Domain registered and owned by wallet/);
  assert.match(standards.replace(/\s+/g, ' '), /Daski is a coordination layer\. Discovery and payment quoting/);
  assert.doesNotMatch(standards, /not a middleman/);
});

test('every service page hands its own service to the agent prompt, inside the buy card', async () => {
  const [view, facts, page] = await Promise.all([
    read('src/views/ServiceDetailPage.tsx'),
    read('src/components/service/ServiceFacts.tsx'),
    read('src/pages/service/[serviceId].astro'),
  ]);

  const order = ['<h1>', 'paragraphs.map', '<ServiceFacts', '<ServiceTrackRecord', '<ServiceFolds'].map((part) => view.indexOf(part));
  assert.ok(order.every((at, index) => at > (order[index - 1] ?? 0)), `page order ${order}`);
  assert.match(view, /<ServiceFacts service=\{service\} prompt=\{children\} \/>/);
  assert.match(facts, /\{prompt\}/);
  assert.match(page, /<AgentPromptSection[^>]*placement="service"[^>]*serviceName=\{service\.name\}/);
  assert.match(page, /gatewayUrl=\{view\.gatewayUrl\}/);
  assert.match(page, /siteUrl=\{view\.siteUrls\[view\.id\]\}/);
  assert.match(page, /You approve each quote by default\./);
});

test('order help hands over a command that is not counted as a setup copy', async () => {
  const [help, copy] = await Promise.all([read('src/pages/help.astro'), read('src/components/CopyPrompt.tsx')]);
  assert.match(help, /<CopyPrompt client:load text="Contact the seller about my order and check for a reply\." \/>/);
  for (const name of ['daski_contact_order_support', 'daski_get_order_status', 'operations.support.lastReply', '/skills/orders.md#contact-support']) {
    assert.ok(help.includes(name), name);
  }
  assert.match(copy, /if \(placement\) \{\s*void recordPromptCopy\(placement\);\s*sendPromptCopyToGa4\(\);\s*\}/);
});

test('link targets clear the header, broken logos hide, and prices may wrap', async () => {
  const css = await read('src/styles/site.css');
  assert.match(css, /\.site :is\(#directory, #for-agents\) \{ scroll-margin-top: 84px; \}/);
  assert.match(css, /body:has\(\.hd \[role="status"\]\) \.site :is\(#directory, #for-agents\)/);
  assert.match(css, /\.site \.co-logo img\[hidden\] \{ display: none; \}/);
  assert.doesNotMatch(css, /\.site \.price dd \{[^}]*nowrap/);
});
