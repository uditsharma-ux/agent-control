# Walkthrough for a recruiter (about three minutes)

**The problem:** an AI agent that handles refunds can be confident and wrong. **The design:** the AI proposes, code checks, a person decides.

1. Open **Guided demonstration** and press **Reset the data and start**.
2. The AI wants to refund ₹8,499. The workspace shows only ₹6,499 is left and there is no photo. Approve is off.
3. Request evidence, play the customer by sending the photo, and confirm it.
4. Change the amount to ₹6,499 and approve.
5. Open **Agent replay**: the whole story, step by step.
6. Open **Simulation Lab** and run it. Point at the held-out results, which are much worse than the designed ones: the honest part.
7. In **Policy Studio**, as Devika Shah, tighten a limit, preview which cases change, publish.

## Design decisions worth talking about
- A balance is a ceiling, not an entitlement.
- Verified records, customer claims, AI statements and missing items are shown separately.
- A failed AI run shows as a failure. It is never replaced by a scripted answer.
- Waiting time raises priority, so ordinary requests are not starved by risky ones.
