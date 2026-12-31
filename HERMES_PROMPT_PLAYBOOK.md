# FULCRUM-INDIA 3.0 — Master Hermes AI Prompt Playbook (150+ Copy-Paste Prompts & 1,000+ Composable Use Cases)

> **Built for your live 21-tool MCP Server (`https://fulcrum-3-version.fulcrumindia1.workers.dev/api/v1/mcp/hermes`)**  
> **Safety Guarantee:** 20 strictly read-only intelligence tools (including full Quant Analytics, Inclusion Stats, Real Mentor Interactions & Cross-Platform Journey/Loan Search) + 1 staging-only Draft Queue tool (`propose_admin_action`). Zero direct live database writes, zero PII/photo/complaint leaks.  
> **Tip:** Replace `[Name]`, `[District]`, `[Sector]`, or `[Product]` with any real value — or drop brackets completely and ask across the whole platform!

---

## Quick Map — Which Chapter Do You Need Right Now?

| # | Category | Best Used For | Primary MCP Tools Triggered |
|---|---|---|---|
| **1** | Daily Solo-Admin Autopilot & Morning Command | Running the entire Directorate in 10 min/day | `#2`, `#10`, `#11`, `#12`, `#13`, `#16` |
| **2** | Deep Founder Intelligence, Journey RAG & Mindset | Understanding any founder deeply before a call | `#4`, `#14` |
| **3** | Suffering, Drop-Off & Early-Warning Rescue | Catching silent quitting & >48h bottlenecks | `#10`, `#11`, `#16` |
| **4** | Guide, Co-Guide & Domain SME Matchmaking | Building high-trust advisory panels & Dream Teams | `#3`, `#5`, `#6`, `#13`, `#19` |
| **5** | Relational Health & Guide/SME Support | Pairing Guides with SMEs & auditing mentor pairs | `#6`, `#14`, `#19` |
| **6** | Peer-to-Peer & B2B Venture-to-Venture Synergies | Connecting FULCRUM founders who help each other | `#15`, `#18`, `#19` |
| **7** | Global & Domestic Market Demand → Suppliers | Turning market trends (cashew, EV, solar, export) into orders | `#15`, `#17`, `#18` |
| **8** | Funding Schemes, Subsidies & Rollout Bottlenecks | Turning 7% scheme adoption into 60%+ execution | `#8`, `#12`, `#13`, `#17` |
| **9** | Setup Costs, Capital Planning & Bankability Prep | Estimating TN CapEx, subsidies & bank interview risks | `#4`, `#8`, `#15`, `#17` |
| **10** | Tamil Nadu District, Cluster & Geographic Strategy | Spotting underserved districts & ODOP clusters | `#1`, `#6`, `#15`, `#16` |
| **11** | Statutory Compliance & Licence Gap Radar | Auditing Udyam, GST, FSSAI, DPIIT & StartupTN gaps | `#4`, `#15`, `#16` |
| **12** | Mentor Capacity, Burnout & SLA Performance | Rewarding star mentors & rebalancing overloaded Guides | `#6`, `#11`, `#12`, `#16` |
| **13** | Executive Board, Quant Stats & Standout Successes | Quant reports, standout winners, female/inclusion & CSR decks | `#1`, `#9`, `#15`, `#20`, `#21` |
| **14** | External `.gov.in` Discovery (Scrapling + Hermes) | Finding new StartupTN/MSME/Central deadlines & drafting cards | Scrapling + `#13`, `#15`, `#17` |
| **15** | Scheduled Cron Recipes + **1,000+ Prompt Matrix** | Automating 80% of work + building any custom prompt | All 19 tools |

---

## 1. Daily Solo-Admin Autopilot & Morning Command (12 Prompts)

1. *"Run my 8:30 AM Directorate Morning Briefing: give me our live KPIs, top 5 CRITICAL suffering founders, overdue >48h chats, and Guides sitting on ready founders with 0 released schemes."*
2. *"Check all unassigned founders right now. For each one, rank the #1 Guide and drop ready-to-approve `ASSIGN_GUIDE` cards into my Area 14 Approve Queue."*
3. *"Inspect every consultation stalled past 48 hours (`get_overdue_consultation_excerpts`). Summarize in 1 line WHY each thread is stuck, and queue polite `NUDGE_MENTOR` or `POST_DIRECTORATE_NOTE` drafts for the top 10."*
4. *"Show me ONLY what requires my personal human judgment today — skip routine low-priority noise."*
5. *"Which open consultations look already answered or abandoned and should be marked Resolved today?"*
6. *"List every founder who tapped `Feeling Stuck` or has an overdue Case Hub task this week, and write a warm 2-sentence Directorate check-in note for each."*
7. *"Compare our `open_consultations`, `unassigned_guide_aspirants`, and `released_scheme_recommendations` today against institutional health targets (85% Guide coverage, 75% chat resolution, 60% scheme adoption) and tell me the #1 lever to pull first."*
8. *"Queue `ASSIGN_SME` cards for all active founders who have a pending SME Referral Request in their Case Hub, picking only COI-clear SMEs with `<5` active cases."*
9. *"Give me a 10-minute Friday Afternoon Cleanup Checklist so zero entrepreneurs head into the weekend blocked."*
10. *"Identify every thread waiting >96 hours (4+ days) where the mentor hasn't replied even once, and suggest whether I should nudge, step in, or replace the mentor."*
11. *"Audit my pending workloads: if I only have 15 minutes today, which 5 actions will create the biggest funding impact for our entrepreneurs?"*
12. *"Prepare a ready-to-approve batch of high-confidence (`>=85%`) Guide assignments and overdue mentor nudges in my Approve Queue."*

---

## 2. Deep Founder Intelligence, Journey RAG & Mindset Analysis (14 Prompts)

13. *"Find `[Pravin]` across the platform, pull his full 30-milestone Journey, Case Hub tasks, 1-on-1 call wrap-ups, and profile. Give me a 1-page Executive Dossier."*
14. *"Based strictly on `[Pravin]`'s Journey Spine, task completion, and call wrap-ups, analyze his entrepreneurial mindset and execution pattern — where does he show strength, and where does he stall?"*
15. *"Summarize `[Business Name]`'s entire evolution from registration to today in 6 chronological bullets so I can walk into a call with them in 30 seconds."*
16. *"Compare `[Founder A]` and `[Founder B]` side-by-side: business readiness, statutory progress, Journey momentum, mentor engagement, and funding proximity."*
17. *"Which founders mention `[packaging / cold storage / machinery / export / bank loan]` anywhere inside their Journey milestones or business profile?"*
18. *"Look at `[Founder Name]`'s missing profile fields, overdue tasks, and Journey silence — write a clear 3-step 14-day action plan their Guide can share with them."*
19. *"Identify our top 10 highest-momentum founders based on Journey frequency, verified Case Hub tasks, and completed 1-on-1 sessions."*
20. *"Which founders are authoring their own Journey milestones actively vs. relying passively on Guides to push them?"*
21. *"Pull `[Founder Name]`'s full dossier and list the top 5 tough questions a Tamil Nadu DIC committee or commercial bank manager will grill them on."*
22. *"Check `[Founder Name]`'s latest 1-on-1 session wrap-up notes — did they actually follow through on the 'Next Steps' decided in that call?"*
23. *"Which founders have strong technical/product backgrounds in their profile but clearly lack financial/compliance execution in their Journey?"*
24. *"Find all founders whose Journey mentions a bank visit, DPR revision, or quotation delay, and group them by exact bottleneck."*
25. *"Prepare a warm 4-bullet handover brief for an incoming replacement Guide taking over `[Founder Name]`'s case."*
26. *"Tell me everything recorded in FULCRUM about `[Name]` — first clarify if they are an Entrepreneur, Guide, or SME (or multi-role)."*

---

## 3. Suffering, Drop-Off & Early-Warning Rescue Radar (12 Prompts)

27. *"How many entrepreneurs are currently suffering (`CRITICAL` or `ELEVATED` distress index), and what are the top 3 root causes across the whole platform?"*
28. *"List the 10 entrepreneurs closest to silently quitting (high distress score + Journey silence >14 days + unanswered chat or `Feeling Stuck`) and prescribe an exact rescue step for each."*
29. *"Break down our Suffering Index by Tamil Nadu district — which district has the highest percentage of struggling founders?"*
30. *"Break down our Suffering Index by sector — are Food Processing founders suffering more than Manufacturing or Tech founders, and why?"*
31. *"Show me every entrepreneur who has a profile `>=75%` complete (highly motivated!) yet is suffering because of institutional bottlenecks (no Guide, stalled chat, or 0 schemes released)."*
32. *"Which entrepreneurs have documents stuck in `UNDER_REVIEW` in their Case Vault waiting on a mentor to review?"*
33. *"Which founders are stuck below `40%` profile readiness and have gone silent for >14 days? Group them by the exact missing fields blocking them."*
34. *"Compare suffering rates among founders with a Guide + SME vs. Guide-only vs. Unassigned — prove the impact of SME assignment."*
35. *"Find every founder with both an overdue consultation (>48h) AND an overdue Case Hub task — queue a Directorate rescue note for each."*
36. *"Which founders have `0` Journey milestones logged since registering — flag them for an immediate welcome check-in."*
37. *"Identify 'hidden suffering': founders who have a Guide assigned and no open complaints, yet have had zero Journey movement in >30 days."*
38. *"Draft a compassionate, non-blaming Directorate outreach message for our top 5 `CRITICAL` distress founders to bring them back into momentum."*

---

## 4. Guide, Co-Guide & Domain SME Matchmaking (14 Prompts)

39. *"Build the ideal 3-person advisory panel (Primary Guide + Co-Guide + Domain SME) for `[Founder Name]` — explain what each covers with zero wasted overlap."*
40. *"Match EVERY currently unassigned founder to their #1 NDA-verified Guide while ensuring no single Guide exceeds 6 active cases — queue all matches in my Approve Queue."*
41. *"Which COI-clear Domain SME best fits `[Founder Name]` right now given their exact Journey roadblocks and missing licences (Udyam/GST/FSSAI/DPIIT)?"*
42. *"Which of our active founders already have a Strategy/Tech Guide but urgently need a Finance/CA or Food Tech SME added?"*
43. *"Find all Food Processing founders without an FSSAI-experienced SME and recommend exact COI-clear SME pairings."*
44. *"Find all Manufacturing/Engineering founders targeting `>Rs 25L` capital who don't yet have a Banker/CA SME assigned."*
45. *"I want to add a Co-Guide for `[Founder Name]` whose current Guide is strong in `[Tech]` — recommend a complementary Guide strong in `[Sales / Govt Schemes / Export]`."*
46. *"Before I replace `[Guide Name]` on `[Founder Name]`'s case, show me the top 3 replacement Guides ranked by sector fit, same-district proximity, and lowest current caseload."*
47. *"Which founders in `[Coimbatore / Madurai / Kanyakumari]` are currently paired with an out-of-district Guide when a local same-district Guide has open capacity?"*
48. *"Check whether any of our `CRITICAL` distress founders would benefit from swapping their Guide vs. adding a specialized Domain SME."*
49. *"Recommend the top 3 Domain SMEs for a founder struggling specifically with `[DPR & CMA projections / Patent & IP / Export IEC / Textile Subsidy]`."*
50. *"Find all early-stage (`Ideation / R&D`) founders with no Guide and pair them with Guides who have mentoring bandwidth (`<=3` cases)."*
51. *"For all `Revenue / Early Traction` founders scaling up, recommend the best growth-stage SMEs and queue the top 5 `ASSIGN_SME` cards."*
52. *"Verify that every candidate you recommend is strictly NDA-signed, COI-clear, and not already overloaded (`<8` active cases)."*

---

## 5. Relational Health & Supporting Guides / SMEs (10 Prompts)

53. *"Look at Guide `[Pravin A]`'s expertise, bio, and current caseload — which Domain SMEs or Co-Guides complement his blind spots best?"*
54. *"Suppose Guide `[Guide Name]` is working on their own venture or needs domain backup in `[Sector]` — who across our Guides, SMEs, and experienced founders can support them?"*
55. *"Audit all Guide + Entrepreneur pairs in `[Chennai]`: which pairs show active Journey progress, and which pairs are stalled or waiting >48h?"*
56. *"Which Guides are sitting on ready founders (`>=60%` profile) with `0` schemes released? Pair each of those Guides with a scheme-savvy SME or draft a supportive nudge."*
57. *"Find Guide-SME duos who share the same district (`[Madurai / Coimbatore / Chennai]`) and complementary skills (e.g., Business Strategy Guide + CA/Legal SME) to form rapid district pods."*
58. *"Which SMEs currently have `0` assigned cases despite having high-demand expertise (`CA / FSSAI / Legal / Export`)? List the top 3 entrepreneurs each idle SME should be assigned to immediately."*
59. *"Show me our multi-role users or Guides whose expertise matches the exact sectors where our founders have the highest distress."*
60. *"Which mentors have both high caseload (`>=5`) AND open consultations (`>=3`)? Recommend which cases to rebalance to available Guides."*
61. *"Identify our top 5 'Star Mentors' (active caseload, fast responses, zero SLA alerts, schemes released) so the Directorate can formally recognize them."*
62. *"Which mentors have had an SLA inactivity alert logged? Summarize their open threads so I can call them personally."*

---

## 6. Peer-to-Peer & B2B Venture-to-Venture Synergies (12 Prompts)

63. *"Look at `[Founder Name]`'s profile, missing statutory licences, and Journey roadblocks — which Proven Peer founders in FULCRUM have ALREADY solved those exact milestones and could share ground tips?"*
64. *"Scan our entire network (`find_ecosystem_synergies`) and find the top 5 B2B Buyer ↔ Supplier pairs among our own FULCRUM entrepreneurs (e.g., food maker ↔ packaging maker, agro grower ↔ food processor)."*
65. *"Which FULCRUM entrepreneurs in `[Coimbatore / Chennai / Madurai]` can supply raw materials, packaging, machining, or software to other FULCRUM entrepreneurs?"*
66. *"Find experienced `Revenue / Scaling` founders in `[Food Processing]` who already have FSSAI + approved schemes and could host a 30-minute peer learning circle for our `Ideation` founders."*
67. *"Which Manufacturing & Engineering founders in FULCRUM could build or fabricate custom machinery/components needed by our Agribusiness founders?"*
68. *"Identify all Tech / SaaS / Digital Marketing ventures in FULCRUM that could help our traditional rural/Tier-2 MSMEs build websites, billing, or D2C storefronts."*
69. *"Who in our network has already navigated Tamil Nadu DIC (`NEEDS / UYEGP / AABCS`) or `PMFME` successfully and can mentor peers applying this quarter?"*
70. *"Find non-obvious cross-sector collaborations across all active ventures in Tamil Nadu (tell me the top 5 synergies I would never notice by just reading sector tags)."*
71. *"Which entrepreneurs share the exact same target customers (`B2B retailers / supermarkets / EV OEMs / hospitals`) and could co-market or bundle products?"*
72. *"If I host a 1-day FULCRUM `[Chennai / Madurai]` Founders Mixer, group our local ventures into 4 high-synergy tables based on who can help whom."*
73. *"Which founders have strong offline manufacturing capacity (`Revenue` stage) that could co-pack or white-label for our `Ideation / MVP` brand founders?"*
74. *"Draft a polite, privacy-safe warm introduction note (no personal phone/email exposed) I can send to `[Founder A]` and `[Founder B]` explaining why they should connect."*

---

## 7. Global & Domestic Market Demand → FULCRUM Suppliers (12 Prompts)

75. *"Global demand for `[cashew / dry fruits / millet snacks]` is booming — expand all relevant keywords, scan our profiles AND Journeys (`match_market_opportunity`), and show me: Direct Suppliers, Adjacent Capable Ventures, Internal Buyers, missing export licences, and matching SMEs."*
76. *"Export demand for `[organic cold-pressed oils / spices / herbal products]` from Tamil Nadu is rising — which FULCRUM ventures can supply it today, and what exact steps (FSSAI, GST, IEC, packaging) separate them from export readiness?"*
77. *"EV 2-wheeler & auto-component demand in Tamil Nadu is surging — which Manufacturing/Engineering ventures in FULCRUM can become Tier-2/Tier-3 suppliers?"*
78. *"Sustainable / biodegradable food packaging demand is exploding — who in FULCRUM can supply it, AND which of our Food Processing ventures urgently need it?"*
79. *"Solar drying, cold-chain, and agritech demand is growing across Tier-2 Tamil Nadu — match our capable ventures and domain SMEs to this opportunity."*
80. *"A retail chain in Chennai wants to source 5 local women-led food & wellness brands — rank our most retail-ready FULCRUM ventures (`Udyam + FSSAI + GST + Revenue/MVP`)."*
81. *"An export buyer from the Middle East / EU wants `[value-added agro / textiles / leather / handicrafts]` — which FULCRUM founders are closest to fulfilling an export order, and which funding schemes help them buy export machinery?"*
82. *"Which FULCRUM ventures are best positioned to capture government procurement (`GeM Portal` / MSME Public Procurement Policy) right now because they already hold Udyam + GST?"*
83. *"If raw material prices for `[edible oil / cotton / steel / packaging]` jump 20% this quarter, which of our ventures are most exposed, and which SMEs should proactively warn them?"*
84. *"Identify which global or Indian megatrends (AI/SaaS, CleanTech, Millet/Health Foods, EVs, Export Manufacturing) already have hidden clusters inside our FULCRUM portfolio."*
85. *"For `[Product/Trend]`, rank our top 5 capable ventures and pair each with: (a) the #1 matching Tamil Nadu/Central subsidy scheme, and (b) the #1 Domain SME to help them scale."*
86. *"Spot internal demand gaps: what inputs, services, or equipment are our founders repeatedly asking for in their Profiles and Journeys that NO ONE in our current cohort supplies yet?"*

---

## 8. Funding Schemes, Subsidies & Rollout Bottlenecks (12 Prompts)

87. *"Attack our low Scheme Adoption right now: call `get_scheme_unlock_bottlenecks`, group all ready (`>=60%`) founders with 0 releases by their assigned Guide, and list the top 2 schemes each Guide should evaluate today."*
88. *"Search our 179-scheme catalogue (`search_schemes_catalogue`) for Tamil Nadu capital subsidy schemes for `[Food Processing / Manufacturing / Textiles]` — include funding ceiling, eligibility, Red Flags, and Panel Nuances."*
89. *"Which schemes in our catalogue specifically support Women-Led or SC/ST entrepreneurs in Tamil Nadu (like AABCS, NEEDS, UYEGP, Stand-Up India), and which of our founders qualify right now?"*
90. *"Run deterministic scheme matching for `[Founder Name]` and explain in plain ELI5 English their top 3 schemes, why they matched, and what 1–2 missing registrations would unlock even more schemes."*
91. *"Which schemes in our catalogue are equity-free grants (like StartupTN TANSEED / NIDHI / BIRAC / SISFS) suitable for our `Ideation / MVP` ventures?"*
92. *"List all collateral-free credit & guarantee schemes (`CGTMSE / Mudra / PMFME / PMEGP`) in our catalogue along with their exact bank-desk Red Flags."*
93. *"Which founders have had schemes formally released to them (`Recommended`) but are still stuck before `Applied`? Identify what is blocking them."*
94. *"Compare `NEEDS` vs. `PMEGP` vs. `PMFME` vs. `AABCS` from our authoritative catalogue — build a crisp decision matrix for our Guides."*
95. *"Which `Red Flags` and `Panel Nuances (Hidden Agenda)` appear most frequently across our top Food Processing & Manufacturing schemes? Summarize the top 10 rejection traps."*
96. *"Find every founder who is ONLY missing `Udyam` or `StartupTN` registration to unlock `5+` high-fit funding schemes."*
97. *"Which Central Government schemes in our catalogue are under-utilized across our Tamil Nadu portfolio?"*
98. *"Draft a clear 3-bullet reminder I can send to `[Guide Name]` highlighting their 3 ready entrepreneurs and the exact top 2 schemes waiting to be released to each."*

---

## 9. Setup Costs, Capital Planning & Bankability Prep (10 Prompts)

99. *"How much setup/funding capital (`quantum_range`) are our `[Chennai]` `[Food Processing]` founders targeting in FULCRUM — and compare that against realistic Tamil Nadu CapEx benchmarks for launching that business?"*
100. *"For `[Founder Name]`'s exact business model, stage, and district, estimate an indicative Tamil Nadu setup cost breakdown (Machinery, Licensing, Working Capital, Own 5–10% Margin) and show how much their top matching govt scheme could subsidize."*
101. *"Slice our entire portfolio by `quantum_range` (`<5L`, `5L–10L`, `10L–25L`, `25L–1Cr`, `>1Cr`) — where is our biggest capital demand concentrated?"*
102. *"Which founders targeting `Rs 25L – Rs 1Cr` are still registered as Proprietorships or lacking GST/Udyam — flag bankability mismatch risks early."*
103. *"Generate an 8-question Bank Credit Officer & DIC Taskforce Mock Interview Defense Sheet tailored to `[Founder Name]` using the exact Red Flags from their top matching schemes."*
104. *"Estimate the total aggregate capital requirement across all active ventures in `[Madurai / Coimbatore / Chennai]` so I can pitch a dedicated MSME lending camp to SBI / Indian Bank / TIIC."*
105. *"Which early-stage founders are asking for `>Rs 50L` capital while still in `Ideation / R&D` with `0` statutory registrations? Recommend a realistic phased funding ladder (Grant → Micro-Subsidy → Term Loan)."*
106. *"For our Food Processing cohort, what is the realistic cost & timeline to complete Udyam + FSSAI + GST + DPR before walking into an MSME bank branch?"*
107. *"Which founders in `Revenue / Early Traction` are ready for working-capital / invoice-discounting / expansion loans rather than first-time startup grants?"*
108. *"Create a plain-English 6-point Bankability Pre-Flight Checklist customized for `[Founder Name]` based on their profile and Journey."*

---

## 10. Tamil Nadu District, Cluster & Geographic Strategy (10 Prompts)

109. *"Compare `[Chennai]` vs. `[Coimbatore]` vs. `[Madurai]` across active ventures, average profile readiness, top sectors, capital demand (`quantum_range`), suffering rate, and local Guide/SME supply."*
110. *"Which Tamil Nadu districts have entrepreneurs registered on FULCRUM but `0` local Guides or `0` local SMEs? Give me a ranked mentor-recruitment priority list."*
111. *"Show me our Tier-2 and rural district founders (outside Chennai) — what are their unique bottlenecks compared to Chennai metro founders?"*
112. *"Map our entrepreneurs against Tamil Nadu ODOP (One District One Product) strengths (e.g., Cuddalore/Panruti cashew, Coimbatore engineering, Madurai food/textiles, Tiruppur apparel, Kanyakumari agro/spices)."*
113. *"Where should FULCRUM host its next physical District MSME & DIC Facilitation Camp to help the maximum number of ready entrepreneurs in 1 trip?"*
114. *"Show every venture in `[District Name]`, their assigned Guide/SME, profile readiness, and whether they have any open >48h chats."*
115. *"Which districts have surplus mentor capacity (idle Guides/SMEs) that can remotely support underserved neighboring districts?"*
116. *"Generate a 1-page District Snapshot for `[Kanyakumari / Trichy / Salem / Tirunelveli]` I can share with the local DIC General Manager."*
117. *"Are there any non-Tamil Nadu / pan-India founders in our cohort? Check if their matched schemes are Central/All-India scoped."*
118. *"Rank our top 5 districts by 'Funding Conversion Readiness' (most ventures with `>=60%` profile + Udyam + assigned Guide)."*

---

## 11. Statutory Compliance & Licence Gap Radar (8 Prompts)

119. *"Audit statutory readiness across all active ventures (`query_ventures_cohort`): how many have Udyam, GST, FSSAI, DPIIT, and StartupTN — and where is the biggest compliance gap?"*
120. *"List every `Food Processing & Agribusiness` venture currently missing **FSSAI** registration — they cannot scale retail or bank loans without it."*
121. *"List every `Private Limited / LLP` venture across FULCRUM so our CA/CS SMEs can remind them about annual ROC / INC-20A / DIR-3 KYC deadlines."*
122. *"List every `MVP / Revenue` stage venture still missing **Udyam MSME** registration (free, takes 15 minutes, unlocks 50+ schemes!)."*
123. *"Which tech/innovative startups in our portfolio qualify for **DPIIT Startup India** + **StartupTN** recognition but haven't marked either yet?"*
124. *"Find all ventures in `[Chennai / Coimbatore]` that have Udyam + GST already — these are our most 'Bank-Ready' enterprises."*
125. *"Group all compliance gaps by assigned Guide so I can see which mentors need a quick compliance refresher playbook."*
126. *"Draft a 1-page plain-English 'First 30 Days Statutory Checklist' tailored to the #1 most common missing licences in our current cohort."*

---

## 12. Mentor Capacity, Burnout & SLA Governance (8 Prompts)

127. *"Show me the complete workload leaderboard across all Guides and Domain SMEs: active cases, open chats, and SLA alert status."*
128. *"Flag every mentor showing early burnout risk (`>=6` active cases OR `>=3` open chats OR any SLA alert) and propose an exact rebalancing plan."*
129. *"Which Guides have `0` assigned founders right now despite having completed their NDA? Match them to our unassigned founders today."*
130. *"Audit our SME pool by domain: do we have enough CA/Finance, Legal, Food Tech, Manufacturing, Marketing, and Export SMEs for our current entrepreneur sector mix?"*
131. *"Tell me the exact 3 specialist domains we MUST recruit new SMEs in next month based on founder demand vs. current SME supply."*
132. *"Which mentors are great at initiating proactive check-ins and logging Journey contributions vs. mentors who only react late?"*
133. *"If `[Overloaded Guide]` takes a 3-week break, which exact Guides should temporarily cover each of their assigned founders based on sector & district?"*
134. *"Prepare a quarterly Mentor Impact Scorecard (anonymized rankings + highlights) for our volunteer Guide & SME appreciation call."*

---

## 13. Executive Board, Donor, CSR & Government Reports (10 Prompts)

135. *"Generate a crisp 1-page Monthly Directorate Board Report strictly separating Measured Live Statistics, Top Operational Bottlenecks, and 5 Concrete Actions for next week."*
136. *"Write a 2-page Impact Brief for a CSR Donor / Foundation highlighting our active ventures, Tamil Nadu district reach, grassroots sectors, mentor-to-founder ratio, and scheme pipeline."*
137. *"Create a Tamil Nadu Government / StartupTN / DIC Partnership Deck Outline backed 100% by our live verified FULCRUM numbers."*
138. *"Draft a Quarterly Institutional Health Audit comparing our Onboarding Funnel: Registered → Profile `>=60%` → Guide Assigned → Scheme Released → Applied/Approved."*
139. *"Quantify the institutional bottleneck cost: how many profile-ready ventures are currently waiting on a Guide or scheme release, and what is their combined indicative `quantum_range` funding potential?"*
140. *"Write an Executive Risk Register for FULCRUM right now covering Mentor SLA gaps, unassigned backlog, scheme adoption lag, and district mentor shortages."*
141. *"Summarize our 3 biggest wins and 3 biggest operational priorities in 6 sharp bullet points for an investor/advisory board WhatsApp update."*
142. *"Build a clean table showing our Sector Mix, Stage Mix, and Top 10 Districts formatted ready to paste into Google Slides or Notion."*
143. *"Identify 5 anonymizable founder success/momentum case studies (using high-momentum Journey data, zero PII) we can spotlight in our institutional newsletter."*
144. *"Create a 90-day Directorate OKR roadmap to take Guide Coverage → 95%, Chat Resolution → 80%, and Scheme Adoption → 50%."*
145. *"Run `get_quant_analytics_and_standouts` and give me a full Quant Research Report: total unique users, female & SC/ST inclusion counts, how many Guides & SMEs actually interacted with aspirants, percentile distributions (median/p75/p90), and exact Guide/SME impact lift."*
146. *"Who are our Top 5 Standout Successes and statistical positive outliers right now based on Stage, Approved Schemes, Statutory Readiness, Revenue, and Journey velocity?"*
147. *"Search ALL Journey milestones (`search_journey_and_outcomes`) for `loan`, `grant`, `sanctioned`, `revenue`, `earned`, `lakh`, and `crore` — tell me which aspirants have real financial traction or funding wins!"*
148. *"How many Guides and SMEs are assigned on paper (`active_caseload > 0`) yet have `0` real interactions (no replies, no check-ins, no Journey notes)?"*

---

## 14. External `.gov.in` Discovery (Scrapling + Hermes Queue) (10 Prompts)

> *Use Scrapling **strictly** on public external government/accelerator sites — never on FULCRUM itself.*

145. *"Use Scrapling to check `startuptn.in` for any newly announced TANSEED, SC/ST Fund, or sector grant cohorts; cross-check against our 179 schemes (`search_schemes_catalogue`), and if new, queue a `DRAFT_SCHEME` card in my Area 14 Approve Queue."*
146. *"Scrape `msmeonline.tn.gov.in` for updates to NEEDS, UYEGP, AABCS, or Capital Subsidy circulars, verify if any ceilings or red flags changed, and flag which of our Tamil Nadu ventures are impacted."*
147. *"Check `pmfme.mofpi.gov.in` for updated ODOP product lists or subsidy guidelines in Tamil Nadu, then call `query_ventures_cohort(sector='Food Processing')` to list every founder who should know."*
148. *"Scan `startupindia.gov.in` and `seedfund.startupindia.gov.in` for active SISFS incubators in Tamil Nadu (Chennai, Coimbatore, Madurai, Trichy) and match them to our `Ideation / MVP` startups."*
149. *"Check `birac.nic.in` and `dst.gov.in` for open Biotech / AgriTech / DeepTech NIDHI-PRAYAS grants, draft any missing schemes via `propose_admin_action(DRAFT_SCHEME)`, and list eligible FULCRUM ventures."*
150. *"Check `apeda.gov.in` and `dgft.gov.in` for current agri-export / cashew / spice export incentives, then call `match_market_opportunity` to list our export-ready agro founders."*
151. *"Search Tamil Nadu SIDCO / TIIC (`tiic.org`) industrial shed & machinery loan updates and match them to our `Manufacturing & Engineering` cohort."*
152. *"Scan `kviconline.gov.in` (PMEGP) for any margin-money or portal rule updates this month and summarize what our Guides need to warn founders about."*
153. *"Monitor major Indian accelerator cohorts (Accel Atoms, Peak XV Surge, IIM-B NSRCEL, IIT-M Incubation Cell) for open applications and match our high-readiness tech/scalable ventures."*
154. *"Weekly Scheme Freshness Audit: compare the top 10 most-matched schemes in our catalogue against their official `.gov.in` URLs and flag any broken links or expired deadlines."*

---

## 15. Copy-Paste `hermes cron` Schedules + The **1,000+ Prompt Matrix Generator**

### Ready-Made Weekly Autopilot Schedules (Run on Your Hermes Laptop)

| Schedule | Name | Prompt to Schedule |
|---|---|---|
| **Daily · 8:30 AM** | `morning-command` | *"Run `get_institutional_overview`, `get_distress_and_suffering_index`, `get_overdue_consultation_excerpts`, and `get_scheme_unlock_bottlenecks`. Deliver a 1-page Morning Brief AND queue high-confidence (`>=85%`) `ASSIGN_GUIDE` and `NUDGE_MENTOR` drafts via `propose_admin_action`."* |
| **Mon · 9:00 AM** | `govt-scheme-radar` | *"Scan `startuptn.in` and `msmeonline.tn.gov.in` via Scrapling for new schemes or deadline changes. Cross-check with `search_schemes_catalogue`, queue any new schemes as `DRAFT_SCHEME`, and list eligible FULCRUM founders."* |
| **Wed · 11:00 AM** | `midweek-synergy` | *"Call `find_ecosystem_synergies` and `get_case_workflow_signals`. Highlight 3 high-value B2B/Peer introductions and any unreviewed Vault documents or `Feeling Stuck` warnings."* |
| **Fri · 5:00 PM** | `weekly-board-brief` | *"Call `get_monthly_institutional_report` and `get_mentor_workload_summary`. Save a clean Friday Executive Summary separating Measured Facts, Wins, Bottlenecks, and Next Week's Top 5 Actions."* |

---

### The **1,000+ Composable Prompt Generator** *(Mix Any 1 Slot From Each Column!)*

Combine **`[A] Target Slice`** × **`[B] Business Lens`** × **`[C] Output / Action`** to build **over 1,000 unique, laser-focused institutional prompts** on the fly (`12 × 10 × 9 = 1,080` distinct combinations!):

| **[A] Target Slice (12 Options)** | **[B] Business Lens (10 Options)** | **[C] Output / Action (9 Options)** |
|---|---|---|
| 1. All active ventures | 1. Suffering / drop-off risk (`0–100`) | 1. Crisp executive table with IDs |
| 2. `[Specific Founder / Guide Name]` | 2. Setup cost & `quantum_range` capital fit | 2. Queue 1-click cards in `Approve Queue` |
| 3. `[Chennai / Coimbatore / Madurai / Kanyakumari / Any District]` | 3. Mindset & Journey execution momentum | 3. Draft polite Directorate check-in notes |
| 4. `[Food Processing / Manufacturing / Tech / Textiles / Agro]` | 4. Top 3 deterministic funding schemes + Red Flags | 4. Build Guide + Co-Guide + SME Dream Team |
| 5. Women-led or SC/ST founders | 5. Missing statutory licences (Udyam/GST/FSSAI/DPIIT) | 5. Find Proven Peer Mentors who solved it |
| 6. `Ideation / R&D` ventures | 6. Global/domestic market supply capability (`[cashew/EV/solar]`) | 6. Find internal B2B Buyer ↔ Supplier pairs |
| 7. `Revenue / Scaling` ventures | 7. Internal B2B sourcing / raw-material demand | 7. Draft a 14-day recovery action plan |
| 8. Unassigned ventures | 8. Overdue chats (`>48h`), tasks & unreviewed vault docs | 8. Build a 1-page DIC / Bank / Board brief |
| 9. Ventures with `0` released schemes | 9. Mentor caseload, burnout & district supply gaps | 9. Generate an 8-question DIC/Bank interview prep |
| 10. Overloaded Guides (`>=6` cases) | 10. Export readiness & GeM procurement eligibility | |
| 11. Idle SMEs (`0` active cases) | | |
| 12. Tier-2 / Rural Tamil Nadu cohort | | |

**Example Formula (`[A3] + [B6] + [C6]`):**
> *"Look at `[Madurai]` ventures (`query_ventures_cohort`), analyze their supply capability for `[cold-pressed oils & agro exports]` (`match_market_opportunity`), and find internal B2B Buyer ↔ Supplier & Packaging pairs across FULCRUM (`find_ecosystem_synergies`) plus queue the #1 Export SME via `propose_admin_action`!"*
