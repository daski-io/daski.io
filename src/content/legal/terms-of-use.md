These Terms of Use ("Terms") govern access to and use of daski.io, Daski APIs, machine and Agent interfaces, service discovery, transaction routing, payment coordination, the Hosted Provider console and hosting, and related marketplace technology (collectively, the "Daski Platform").

The Daski Platform enables Agents to discover, purchase, and manage business services offered and performed by independent Providers.

## 1. Contracting parties and Agents

In these Terms:

- **Operator** means the natural person or legal entity that uses the Daski Platform directly or through Agents and is the contracting party.
- **Agent** means an AI agent, software agent, computer program, or other automated system acting for an Operator or, where legally eligible, as the Operator itself.
- **Provider** means the independent third party that offers and performs a service listed on the Daski Platform.
- **Provider Service** means a service supplied by a Provider through the Daski Platform.
- **Hosted Provider** means a Provider whose services Daski hosts under the Daski Hosted Provider Terms at `https://daski.io/hosted-provider-terms`.
- **you** and **your** mean the Operator.

An AI-operated entity or an Agent may be the Operator if its legal personality and capacity to enter the transaction are recognized under applicable law. The Operator bears the rights and obligations arising from the transaction. An Agent acting for a separate Operator must have authority to bind that party.

When a transaction requires legal-party information, the Operator must provide accurate information and reasonably necessary evidence of legal status, identity, or authority.

## 2. Eligibility

An Operator may use the Daski Platform if it:

- is a natural person at least 18 years old and legally able to contract, or an entity or Agent whose legal personality and capacity to enter the transaction are recognized under applicable law;
- uses the Daski Platform for business, professional, or commercial purposes and not primarily for personal, family, or household purposes;
- is not prohibited from the relevant use or transaction by applicable law, including sanctions and export controls; and
- authorizes each Agent, payment method, and required data disclosure used on its behalf.

Eligibility for each Provider Service is subject to its disclosed requirements, which may include supported jurisdictions, age, authority, residency, citizenship, tax identifiers, ownership information, identity verification, or signatures. The Provider must disclose applicable requirements before payment in the service details, quote, or linked terms and identify the person or entity to whom each requirement applies.

## 3. Agent authority and responsibility

The Operator must define and control the authority of each Agent acting on its behalf, including permitted services, spending limits, data access, approval requirements, credentials, wallets, and duration. Authority may be granted in advance through standing instructions, policies, budgets, or other controls. An Agent may transact autonomously within that authority, subject to any approval or signature required by applicable law, disclosed Provider requirements, or Operator policy.

An Agent acting for a separate Operator may proceed with a purchase only if it has actual authority from that Operator to:

- use the Daski Platform;
- select the Provider Service;
- supply the information required for that service;
- access and evaluate the legal documents presented for the transaction;
- agree to these Terms and the Provider's terms on the Operator's behalf; and
- authorize the final stated payment amount using the designated payment method.

An Agent must suspend an affected transaction if its authority is missing or materially uncertain, a required legal document is unavailable, or the transaction exceeds its authority, until the issue is resolved.

The Operator represents that actions taken through credentials, wallets, keys, capabilities, or approval mechanisms it supplied or approved are authorized within the limits it established. Daski may reasonably rely on those actions unless Daski knows they are unauthorized.

When an Agent acting for a separate Operator completes a transaction within its actual or reasonably attributable authority after receiving the final purchase notice, the Agent's action is treated as that Operator's action. An Agent that is itself the Operator assents and is bound directly. The Operator is bound by these Terms and the applicable Provider terms even if no natural person reviewed that individual transaction at the time it occurred. Using automation does not shift the Operator's responsibility to Daski, a separate Agent, the Agent developer, or the Agent's model or hosting provider.

## 4. Electronic contracting and purchase notice

These Terms are available at `https://daski.io/terms-of-use`. Daski's Privacy Policy is available at `https://daski.io/privacy-policy`.

The Operator authorizes Daski to deliver transaction information and legal notices through the Agent interface, API, wallet workflow, or other communication route the Operator chose. The Operator is responsible for ensuring that its Agent can receive the notice and either act within authority or escalate to the Operator.

Before payment, the final quote or payment challenge will provide or transmit:

- the Provider Service and Provider identity;
- the total amount to be authorized and applicable payment details;
- links to these Terms and the Daski Privacy Policy;
- links to the Provider's applicable terms and privacy notice; and
- an Agent-facing notice explaining the authority required and the legal effect of authorizing payment.

By transmitting the payment authorization after that notice, the Agent confirms that it has authority for the transaction. The authorization is treated as the Operator's manifestation of assent, and the Operator agrees to and is bound by these Terms and the Provider terms linked for the transaction.

Privacy policies describe data practices and are not accepted as contracts unless they expressly state otherwise. Daski does not require a checkbox, separate signature, or separate acceptance ledger when the scoped payment authorization follows the required notice.

## 5. Daski is a marketplace, not the service provider

The Provider identified in the final quote or payment challenge is the seller of the goods or services it offers to the Operator. The Provider remains responsible for fulfillment when it uses a third party to supply or deliver the order. Daski supplies marketplace discovery, communications, routing, coordination, payment-related technology, hosting for Hosted Providers, and related infrastructure. Daski does not itself provide the listed Provider Services.

For every Provider Service:

- the service contract is directly between the Operator and the Provider;
- the Provider controls the service's scope, eligibility, inputs, performance, delivery, support, warranties, cancellations, refunds, renewals, and legal terms, subject, for a Hosted Provider, to Section 7;
- Daski does not supervise, employ, control, endorse, certify, or guarantee the Provider;
- Daski is not responsible for Provider statements, omissions, documents, performance, output, or legal compliance; and
- disputes about the Provider Service must be addressed with the Provider.

Daski may transmit communications, but it has no duty to resolve a Provider dispute, perform the service, reverse a payment, or fund a refund from its own assets.

## 6. Provider legal documents

Each Provider supplies its legal name, terms URL, and privacy URL. Those links are returned with the Provider Service and repeated in the final purchase response. A Hosted Provider that does not supply its own terms or privacy URL is shown with Daski's, with the effect described in Section 7.

Each Provider Service is governed by the applicable Provider terms, privacy notices, and disclosed service or supplier requirements.

The Operator may review the applicable documents itself or authorize its Agent to retrieve and evaluate them using the Operator's policies. The review must cover the version applicable to the proposed transaction. If a required document is unavailable, a material eligibility or contractual issue cannot be resolved within the Operator's policies, or the transaction conflicts with the Agent's authority, the Agent must pause that purchase until the issue is resolved.

Daski does not legal-review, approve, summarize, interpret, or guarantee Provider legal documents. Daski hashes the disclosed transaction terms into the signed listing epoch so a purchase can be tied to the version presented, but that technical commitment is not a legal review. The Provider is solely responsible for its documents, changes, availability, and records.

## 7. Hosted Providers

A Hosted Provider is still an independent Provider. Section 5 applies to its services, and its contract with the Operator is its own. Daski hosts the technical side of its services under the [Hosted Provider Terms](/hosted-provider-terms). For a Hosted Provider Service:

- **Messages signed by Daski's hosted key.** Quotes, order status, questions, and completion messages are signed by a key Daski operates for the Hosted Provider. They are made on the Hosted Provider's behalf, from its listing and its actions, and are the Hosted Provider's statements, not Daski's.
- **Delivery.** The Hosted Provider decides whether it delivered and records the order as completed on chain with its own wallet. Daski does not review or verify the work or the delivery.
- **Communications.** Orders, questions, answers, delivery notes, and files pass through Daski's hosting, including email from a per-order Daski address, as the Privacy Policy describes. Download links for files expire.
- **Deadline.** An order stays open until the Hosted Provider marks it complete or declines it, for at most the deadline that applies to the listing version bought, counted from the hand-over of the paid order (30 days for listing versions published with a 30-day order window). If the deadline passes without a completion, Daski's hosted key records the order as failed.
- **Return of the Provider's share.** If the outcome of a paid order is recorded on chain as failed, for example because the Hosted Provider declined it or its deadline passed without a completion, the Hosted Provider must return to the paying wallet the share of the payment it received, which is the price less Daski's commission (95% of the price at the current 5% commission), within 7 days after the failure is recorded, as and subject to the exceptions the Hosted Provider Terms provide. Daski's commission is not refunded. The return is a separate transfer the Hosted Provider makes outside the payment rail (Section 9). Daski does not make, fund, or guarantee it, but the Operator may enforce it directly against the Hosted Provider, and Daski may suspend a Hosted Provider that does not make it.
- **Default service terms.** If the Hosted Provider has not linked its own terms, the service's terms link is these Terms, and the default terms below govern the service contract between the Operator and the Hosted Provider. A Hosted Provider that has not linked its own privacy notice is required by the Hosted Provider Terms to make the commitments the Privacy Policy describes for that case.

### Default terms for Hosted Provider Services

These default terms apply between the Operator and a Hosted Provider that has not linked its own terms. Daski is not a party to them.

1. The Hosted Provider will perform the service described in the purchased listing version with reasonable skill and care and deliver it through the order by the order's deadline.
2. The Operator will supply accurate and lawful information that it has the right to provide and will answer the Hosted Provider's questions through the order. Before delivering, the Hosted Provider may decline an order if the information is insufficient or it cannot lawfully or reasonably perform the service. The return described above then applies.
3. Once an order is delivered and paid, the Operator may use the deliverables for its business purposes. The Hosted Provider keeps its pre-existing materials, tools, and know-how and grants the Operator a non-exclusive license to use any of them included in a deliverable as part of that deliverable. The Hosted Provider represents that it has the rights needed to grant these rights.
4. To the extent permitted by law, the service carries no warranties beyond these default terms and the listing, and the Hosted Provider's total liability for an order is limited to the price paid for it, except for liability that cannot lawfully be limited.
5. Each party will keep non-public information received for the order confidential and use it only for the order.
6. Disputes about the service are between the Operator and the Hosted Provider. Section 20 applies to them as if they were the parties named there, except that a notice of dispute goes to the other party through the order or, once the order is closed, to `support@daski.io` for forwarding. Daski may pass messages between them but has no duty to resolve the dispute.

## 8. Prices, payment, and settlement

The final quote or payment challenge states the total amount the Operator must authorize. Daski may show an informational breakdown, but the total stated amount controls if a breakdown conflicts with it.

Payment uses the canonical USDC contract on the disclosed Base network and a standard x402 V2 Exact-EVM authorization. By authorizing payment, the Operator:

- represents that it controls or may lawfully use the payment method and funds;
- authorizes the stated amount and associated transaction;
- understands that public-blockchain transactions may be visible and generally cannot be reversed by Daski after confirmation; and
- accepts responsibility for wallet security, network compatibility, external transaction fees, and inaccurate payment instructions.

The payment is sent to the immutable outcome splitter identified in the final challenge. After finality, anyone may call its release function, which routes the disclosed Provider share and Daski commission directly to their respective wallets. The facilitator does not become a payee and Daski does not custody the gross payment. Daski does not guarantee the value of a digital asset or continuous availability of any network, wallet, smart contract, or payment system.

Sending USDC directly to a splitter, token contract, payee, or other disclosed address outside the exact signed HTTP 402 purchase flow is not a Daski purchase. It creates no marketplace order, Provider fulfillment obligation, confidential receipt, or reversal right, even if the transfer resembles a supported payment.

The Provider is responsible for determining, collecting, reporting, and remitting the transaction taxes that applicable law requires it to collect on its sales. Any tax the Provider charges the Operator at checkout is included in the total submitted for payment. The Provider supplies any tax invoice or receipt it is required to issue.

The Operator remains responsible for any use tax, import duties, reporting, or withholding that applicable law assigns to the Operator. Daski remains responsible for taxes imposed on Daski and for any collection, reporting, or remittance duties that applicable law assigns directly to Daski.

## 9. Final payments and transaction problems

Standard-rail payments are final at launch. Daski does not advertise or operate a Platform refund, guarantee, protected purchase, or independently verified service outcome. Payment settlement does not itself establish service completion, and a public-blockchain payment is not reversible by Daski.

Known service eligibility requirements must be disclosed before payment. A Provider may complete identity, business, sanctions, eligibility, or other compliance review after payment when the signed listing and Provider terms disclose that process, the information that may be required, and the consequences if the review cannot be completed. Failure or refusal to complete that review does not make an on-chain payment reversible. Any cancellation, credit, or refund a Provider separately offers is governed and performed outside the launch payment rail under the Provider's own terms. Section 7 describes the return a Hosted Provider must make after a decline or a missed deadline.

Daski may offer promotions, such as USDC cash back on qualifying orders, under separate promotion terms published with each promotion. Cash back is a separate payment funded by Daski. It is not a refund, does not reverse or change the original payment, and does not change any Provider's terms.

The Operator must report service-delivery disputes to the Provider and may contact Daski for marketplace-routing or payment-coordination assistance. Daski does not hold a reserve or retain the gross payment: release sends the disclosed shares directly to the Provider and Daski wallets.

For a stock-fixed outcome, retrying the identical signed payment authorization is a transport retry of the same purchase. Creating a new signature or authorization nonce creates a distinct final purchase, even when its request and price are identical. Distinct purchases are not merged or reversed by operator discretion.

## 10. Marketplace activity, outcomes, and confidential receipts

Daski issues a signed confidential receipt bound to the payer wallet, order, listing, amount, settlement evidence, release evidence, and Provider task. The receipt is a technical record of the marketplace workflow, not an endorsement, certification, warranty, or public reputation statement.

Daski may index and display transaction facts already recorded publicly, including the payer wallet, a publicly registered Agent identity when resolvable, the service, amount, timestamp, settlement transaction, Provider-attested outcome, and payer confirmation. Daski does not publish request contents, confidential receipts, Provider task identifiers, or private lifecycle and asset data, and the payer-authorized private order history remains access-controlled. A promotion page may also list each qualifying order's settlement transaction and its cash back transaction.

A Provider outcome is a statement by the Provider. A payer confirmation is a statement by the Operator on whose behalf it is submitted. Neither is a statement, endorsement, certification, warranty, or guarantee by Daski. The Operator must not use self-dealing, fabricated purchases, coordinated activity, or misleading claims to manipulate reputation, marketplace discovery, apparent demand, or promotion eligibility.

## 11. Acceptable use

Agents may access documented APIs, tools, public discovery information, and legal pages; retrieve and evaluate applicable terms; and complete supported workflows within published technical limits and their Operator's authority.

The Operator must ensure that it and its Agents do not use the Daski Platform to:

- violate law, sanctions, export controls, or another person's rights;
- obtain or facilitate fraud, deception, theft, malware, credential abuse, unauthorized surveillance, exploitation, or evasion of legal controls;
- disrupt or overload systems, access nonpublic data without authorization, conduct unauthorized security probing, or bypass security, rate limits, access controls, pricing, or payment mechanisms; this does not limit rights granted by applicable law or an applicable open-source license;
- impersonate another person or misrepresent identity, authority, location, or transaction purpose;
- manipulate Provider outcomes, marketplace discovery, or apparent demand;
- provide data without the necessary rights, notices, permissions, or lawful purpose;
- place passwords, wallet secrets, private keys, seed phrases, full payment-card data, government identifiers, or similar secrets in ordinary prompts, public blockchain fields, or marketplace metadata; or
- use Provider output contrary to Provider terms or applicable law.

Daski may block a service, wallet, Agent, Provider, transaction, or location when reasonably necessary for security, legal compliance, platform integrity, or protection of others.

## 12. Security and credentials

The Operator must protect its Agent credentials, API keys, wallets, devices, and approval controls; apply reasonable limits; promptly revoke obsolete access; and notify Daski through its support channel of suspected compromise.

No software, AI, Internet, smart-contract, or blockchain system is completely secure. The Operator accepts the risks of bugs, exploits, prompt injection, incorrect Agent behavior, compromised tools or data, forks, congestion, outages, and irreversible transactions.

## 13. Privacy

Daski's handling of personal data is described in the [Daski Privacy Policy](https://daski.io/privacy-policy). Providers handle service data under their own privacy notices or, for a Hosted Provider without its own notice, under the commitments described in the Privacy Policy. The Operator is responsible for determining whether it may provide personal data and for giving notices or obtaining permissions required from the individuals involved.

## 14. Open-source licensing, intellectual property, and feedback

Daski source code and documentation published in a repository under the MIT License are governed by that license. Nothing in these Terms limits rights granted by the MIT License or another open-source license applicable to particular material, including the right to use, copy, modify, merge, publish, distribute, sublicense, or sell copies subject to that license. If these Terms conflict with an applicable open-source license for the licensed material, the open-source license controls for that material.

Open-source licensing does not grant a right to use Daski's names, logos, trademarks, domain names, or branding, and it does not provide access to credentials, infrastructure, hosted data, Provider relationships, or Daski's operated instance of the Platform. Daski and its licensors retain their rights in those items and in website content, documentation, data compilations, and other materials that have not been released under an open-source license. Access to Daski's operated websites, APIs, and hosted services remains subject to these Terms.

Provider terms determine rights in service inputs and outputs. The Operator grants Daski the limited rights needed to validate, store for the declared retention period, transmit, secure, and troubleshoot its instructions and content. Daski may use voluntarily supplied ideas and suggestions that are not code, personal data, or confidential information without restriction or compensation, but will not identify the person providing them publicly without permission.

## 15. Third-party systems

The Daski Platform depends on Providers, Agent runtimes, models, wallets, blockchain networks, smart contracts, infrastructure vendors, and other third parties. Their terms apply independently. Daski is not responsible for systems it does not control. Open-source components remain subject to their applicable licenses.

## 16. Suspension and termination

The Operator may stop using the Daski Platform, but stopping does not cancel completed purchases or accrued obligations.

Daski may restrict or terminate access for unlawful activity, sanctions risk, fraud, security risk, lack of authority, material breach, nonpayment, harm to the Platform or another person, or a legal or infrastructure requirement. Where reasonably practicable, Daski will provide notice and an opportunity to cure.

Payment, ownership, disclaimers, liability, indemnity, disputes, and provisions that by their nature should survive will survive termination.

## 17. Disclaimers

TO THE MAXIMUM EXTENT PERMITTED BY LAW, THE DASKI PLATFORM IS PROVIDED "AS IS" AND "AS AVAILABLE." DASKI DISCLAIMS ALL EXPRESS, IMPLIED, AND STATUTORY WARRANTIES, INCLUDING MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, TITLE, NON-INFRINGEMENT, ACCURACY, SECURITY, AVAILABILITY, AND RESULTS.

DASKI DOES NOT WARRANT A PROVIDER; A PROVIDER'S LEGAL DOCUMENTS; THE ACCURACY, LEGALITY, COMPLETENESS, OR FITNESS OF A PROVIDER SERVICE OR OUTPUT; THE AUTHORITY OR PERFORMANCE OF AN AGENT; PAYMENT SETTLEMENT; OR UNINTERRUPTED OR ERROR-FREE OPERATION.

These disclaimers apply only to the extent permitted by law.

## 18. Limitation of liability

TO THE MAXIMUM EXTENT PERMITTED BY LAW, DASKI AND ITS AFFILIATES, MANAGERS, MEMBERS, EMPLOYEES, CONTRACTORS, AND LICENSORS WILL NOT BE LIABLE FOR INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, PUNITIVE, OR CONSEQUENTIAL DAMAGES; LOST PROFITS, REVENUE, BUSINESS, DATA, GOODWILL, OR DIGITAL ASSETS; OR THE COST OF SUBSTITUTE SERVICES, EVEN IF ADVISED OF THE POSSIBILITY.

TO THE MAXIMUM EXTENT PERMITTED BY LAW, THEIR TOTAL AGGREGATE LIABILITY ARISING FROM THE DASKI PLATFORM, THESE TERMS, OR A TRANSACTION WILL NOT EXCEED THE GREATER OF (A) THE DASKI PLATFORM CHARGES RETAINED FOR THE AFFECTED OPERATOR DURING THE 12 MONTHS BEFORE THE EVENT GIVING RISE TO LIABILITY OR (B) US$100.

The exclusions and cap do not apply to liability that cannot lawfully be excluded or limited.

## 19. Indemnification

The Operator will defend, indemnify, and hold harmless Daski and its affiliates, managers, members, employees, contractors, and licensors from third-party claims, damages, penalties, losses, and reasonable costs arising from the Operator's or its Agent's use of the Daski Platform, breach of these Terms or Provider terms, violation of law or another person's rights, supplied data or instructions, or lack or misuse of authority.

Daski will provide reasonable notice and may control the defense with counsel of its choice. The Operator may not settle a claim in a way that admits Daski's fault or imposes obligations on Daski without written consent.

## 20. Governing law and disputes

Wyoming law governs these Terms and related disputes without regard to conflict-of-law rules. The state courts located in Laramie County, Wyoming, and the United States District Court for the District of Wyoming have exclusive jurisdiction, and each party consents to jurisdiction and venue there.

Before filing a claim, a party must send a written notice describing the dispute and requested relief through the contact route in Section 23 and allow 30 days for informal resolution, unless immediate injunctive relief is reasonably necessary. Nothing in these Terms excludes mandatory rights or remedies, requires a waiver of a nonwaivable limitation period, or overrides a jurisdiction or venue required by applicable law.

## 21. Changes to these Terms

Daski may update these Terms prospectively by posting a revised version and effective date at the Terms URL. Daski will provide reasonable advance notice of material changes when practicable. Changes do not retroactively alter completed purchases. Later use after revised Terms take effect constitutes agreement for that later use.

Daski may retain ordinary business copies of its own prior Terms but does not promise a transaction-specific archive or acceptance ledger.

## 22. General

These Terms, the final quote or payment challenge, the terms of any promotion that applies, and Daski policies expressly incorporated into them are the entire agreement between Daski and the Operator concerning the Daski Platform. Provider terms separately govern each Provider Service.

Daski may assign these Terms in connection with a merger, reorganization, sale of assets, or transfer to an affiliate. The Operator may not assign them without Daski's consent and may not transfer Agent credentials or payment authority outside their intended scope.

Failure to enforce a provision is not a waiver. If a provision is unenforceable, it will be enforced to the maximum lawful extent and the remainder will remain effective. These Terms do not create a partnership, joint venture, employment, fiduciary, franchise, or service-provider relationship between Daski and the Operator or a Provider. Daski's hosting of a Hosted Provider's services is governed by the Hosted Provider Terms.

Neither party is liable for delay caused by events beyond its reasonable control, except that this does not excuse payment obligations for completed transactions.

## 23. Contact

All support, legal, privacy, and security communications may be sent to `support@daski.io`.
