# Decision: the customer owns, approves and merges their own work; the operator never does

- **Date:** 2026-12-10
- **Task:** 6fix (`tasks/6fix/TASK_BRIEF.md`), a correction of task 6 (`tasks/6/PLAN.md`)
- **Who:** Halit, the owner of this project, in the project thread "Audit every PR" (15 questions, answered one by one)
- **Source:** Halit's messages and decision-card answers of 2026-12-10, after an audit of PRs 1-62 found that PRs 50,
  53, 58 and 62 built a single-owner product against his intent

## The product, in Halit's words

A self-service product: customers write tasks, AI agents build, security-check and review the code in sealed
containers, and customers approve and merge their own PRs. The operator (Halit) does not approve customer work. No
framework or agent logic may end up in customer repos. Halit is cost-sensitive and wants no wasted PRs.

"HOW THE FUCK DO YOU THINK WE WOULD BE ABLE TO SELL A PRODUCT THAT REQUIRES ME TO OWN THE REPO, WHY WOULD ANY CUSTOMER
WANT ME TO OWN THEIR REPO"

## Decision (Halit's 15 answers)

1. **Who owns the app repo:** the customer, under their own GitHub account or their company's organization.
2. **How the service reaches it:** through Halit's GitHub App, which the customer installs on the repos they select.
3. **Who merges:** the customer, in their own repo, or the App automatically, chosen per repo by the customer. "THE
   CUSTOMER WILL MERGE IT OR AUTOMATICALLY, TO THEIR OWN REPO, DO NOT CONFUSE IT WITH OUR REPO".
4. **Risky changes** (new packages, deletions, data changes) need the customer's own approval label. An automatic
   merge waits for it too.
5. **Where tasks come from:** Halit's desktop app and web app ("OUR APP WILL HAVE A UI, A DESKTOP APP AND A WEB APP").
   Until they exist there is no customer intake; only Halit starts test tasks.
6. **Where the notes live:** one private workspace repo per customer on Halit's side for now; the apps' own storage
   later.
7. **Price levels:** two. One runs on Halit's AI account; a cheaper one runs on the customer's own AI key.
8. **The repo's safety rules:** the customer sets them up from a guided checklist and the system verifies them before
   any work starts. Having the App set the rules up for the customer is a separate paid option ("A AND B SHOULD BE AN
   OPTION AS A SEPARATE PRICING").
9. **Rejected work:** the agents fix it, up to a limit the customer sets: the number of fix rounds and a spend cap
   ("A BUT USERS SHOULD BE ABLE TO SET THE NUMBER OF ROUNDS OR SPEND CAP"). Assumption stated to Halit and not
   contradicted: on Halit's AI account the customer chooses up to the plan's limit; on their own key, any limit.
10. **What the customer sees:** a plain summary in the PR.
11. **The operator's role:** watch and support only. Halit never approves, merges or changes customer PRs.
12. **When a customer leaves:** access stops at once; their data is deleted after a grace period.
13. **PR 62:** closed unmerged; its good parts (the dependency risk list and the package dates) are reused with the
    customer as the approver.
14. **Scope of the one fix PR:** fix the wrong parts, add customer-set fix rounds and spend cap, record these answers,
    rewrite the plan. The apps, customer AI keys and data deletion stay planned only.
15. **Branch:** `fix/6fix-customer-in-charge`.

## What this replaces

- `tasks/6/PLAN.md` "Customer repos still need a person for risky merges ... the person's recorded approval" and
  "plus the person's recorded approval for risky merges": the approver is the customer, never the operator.
- PR 53 (6b): onboarding accepted only repos owned by the operator's own account, and changed the customer's repo
  settings with the operator's login. Now: any customer account or organization; onboarding only reads, through the
  App, and prints the customer's checklist.
- PR 53 / PR 62: approval labels counted only from the operator. Now: from the customer (a person with access to
  their repo), never from the operator, unless the operator owns the app repo (their own test repo).
- PR 58 (6c): "Read the PR and merge it yourself; the runner never merges". Now: the customer merges, or the App
  merges automatically when the customer chose that for the repo.

## How reviews use this

Every security gate and code review of a change to this framework checks the change against this decision (and the
other files in `tasks/decisions/`), not only against the task's own brief: a change that puts the operator in charge of
customer work, or puts framework or agent logic into a customer repo, is a blocker even when it matches its brief.
