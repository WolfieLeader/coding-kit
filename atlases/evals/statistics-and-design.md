# Statistical design and evaluation methodology

Factual statistical formulas, numerically verified power and interval tables, multi-run variance decompositions, parity controls, hidden-test isolation mechanisms, harness sanity-check matrices, and multi-reviewer panel metrics for paired two-arm and four-arm coding-agent evaluations. Snapshot date: 2026-12-30.

## Paired binary inference: McNemar's test and power calculations

### Paired 2×2 outcome table and variance reduction

When two arms $A$ and $B$ run on the **same** $N$ tasks with binary pass/fail verdicts $s_{A,i}, s_{B,i} \in \{0, 1\}$, outcomes partition into four counts ($N = a + b + c + d$):

| | Arm $B$ passes ($1$) | Arm $B$ fails ($0$) | Row total |
| --- | ---: | ---: | ---: |
| **Arm $A$ passes ($1$)** | $a$ (concordant pass) | $c$ (Arm $A$ only) | $a + c$ |
| **Arm $A$ fails ($0$)** | $b$ (Arm $B$ only) | $d$ (concordant fail) | $b + d$ |
| **Column total** | $a + b$ | $c + d$ | $N$ |

- Marginal pass rates: $\hat{p}_A = (a + c)/N$ and $\hat{p}_B = (a + b)/N$.
- Paired difference: $\hat{\Delta} = \hat{p}_B - \hat{p}_A = (b - c)/N$.
- Discordant count and proportion: $D = b + c$, $\hat{p}_D = (b + c)/N = \hat{p}_{01} + \hat{p}_{10}$.
- Under pairing, Miller ([arXiv:2411.00640v1](https://arxiv.org/abs/2411.00640), Section 4.2) writes the variance of the mean difference across questions as:

```text
Var(p_B - p_A)_paired   = (Var(s_A) + Var(s_B) - 2 * Cov(s_A, s_B)) / N
SE(p_B - p_A)_paired    = sqrt(SE_A^2 + SE_B^2 - 2 * SE_A * SE_B * Corr(s_A, s_B))
```

When task difficulty causes positive correlation $\operatorname{Corr}(s_A, s_B) > 0$ across arms, the $-2\operatorname{Cov}(s_A, s_B)$ term strictly reduces estimator variance relative to an unpaired comparison ($\operatorname{SE}_{\text{unpaired}} = \sqrt{\operatorname{SE}_A^2 + \operatorname{SE}_B^2}$). For example, at $\operatorname{Corr}(s_A, s_B) = 0.5$ with equal variances, pairing cuts difference variance by 50% (and standard error by $1 - 1/\sqrt{2} \approx 29.3\%$).

### Four McNemar test variants

Under $H_0: p_{01} = p_{10}$ (equivalently $p_A = p_B$), inference depends solely on the discordant counts $(b, c)$ (McNemar 1947, [doi:10.1007/bf02295996](https://doi.org/10.1007/bf02295996); comparison in Fagerland, Lydersen & Laake 2013, [doi:10.1186/1471-2288-13-91](https://doi.org/10.1186/1471-2288-13-91)):

| Variant | Test statistic / p-value | Documented statistical properties (Fagerland et al. 2013) |
| --- | --- | --- |
| **Asymptotic $\chi^2$** | $\chi^2 = (b - c)^2 / (b + c)$ compared to $\chi^2_1$ | Closely tracks nominal $\alpha$ for moderate/large $D = b + c$; can exceed nominal Type I error when $D < 25$ |
| **Continuity-corrected (Edwards)** | $\chi^2_{\text{cc}} = (\|b - c\| - 1)^2 / (b + c)$ | Overly conservative; actual Type I error stays below nominal $\alpha$ with reduced power |
| **Exact conditional binomial** | $p_{\text{exact}} = 2 \sum_{j=0}^{\min(b,c)} \binom{D}{j} 0.5^D$ (capped at $1$) | Guarantees Type I error $\le \alpha$ for all $D$, at the cost of discreteness conservatism and larger $N$ |
| **Mid-p McNemar** | $p_{\text{mid}} = p_{\text{exact}} - \binom{D}{b} 0.5^D$ (for $b \ne c$) | Reduces discreteness conservatism; empirical Type I error stays close to $\alpha = 0.05$ with higher power than exact conditional |

### Sample-size and power calculations

Connor (1987, [doi:10.2307/2531961](https://doi.org/10.2307/2531961)) gives the asymptotic sample size for a two-sided McNemar test at significance level $\alpha$ and power $1 - \beta$ given discordant proportion $p_D = p_{01} + p_{10}$ and target delta $\Delta = |p_{01} - p_{10}|$ (with $p_D \ge \Delta$):

```text
N_Connor = ceil( [ z_{1 - alpha/2} * sqrt(p_D) + z_{1 - beta} * sqrt(p_D - Delta^2) ]^2 / Delta^2 )
```

where $z_{0.975} = 1.9600$, $z_{0.80} = 0.8416$, and $z_{0.90} = 1.2816$. The exact unconditional power of the two-sided exact binomial McNemar test integrates rejection probabilities over $D \sim \operatorname{Binomial}(N, p_D)$ and $B \mid D \sim \operatorname{Binomial}(D, p_{01}/p_D)$.

Numerically verified task counts $N$ (two-sided $\alpha = 0.05$, unless adjusted for 3 or 6 Bonferroni contrasts):

| Target $\Delta$ | Discordant $p_D$ ($p_{01}, p_{10}$) | Connor 80% ($\alpha=0.05$) | Exact McNemar 80% ($\alpha=0.05$) | Connor 90% ($\alpha=0.05$) | Connor 80% (3 contrasts, $\alpha=0.0167$) | Connor 80% (6 contrasts, $\alpha=0.0083$) |
| ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 0.05 | 0.15 (0.100, 0.050) | 469 | 498 | 627 | 626 | 724 |
| 0.05 | 0.20 (0.125, 0.075) | 626 | 658 | 837 | 835 | 966 |
| 0.05 | 0.25 (0.150, 0.100) | 783 | 817 | 1,047 | 1,045 | 1,209 |
| 0.05 | 0.30 (0.175, 0.125) | 940 | 975 | 1,257 | 1,254 | 1,451 |
| **0.10** | **0.15 (0.125, 0.025)** | **116** | **122** | **154** | **155** | **179** |
| **0.10** | **0.20 (0.150, 0.050)** | **155** | **168** | **206** | **207** | **240** |
| **0.10** | **0.25 (0.175, 0.075)** | **194** | **207** | **259** | **259** | **300** |
| 0.10 | 0.30 (0.200, 0.100) | 234 | 249 | 312 | 312 | 361 |
| 0.10 | 0.40 (0.250, 0.150) | 312 | 329 | 417 | 417 | 482 |
| 0.15 | 0.20 (0.175, 0.025) | 68 | 72 | 90 | 91 | 105 |
| 0.15 | 0.25 (0.200, 0.050) | 85 | 92 | 113 | 114 | 132 |
| 0.15 | 0.30 (0.225, 0.075) | 103 | 112 | 136 | 137 | 159 |
| 0.20 | 0.25 (0.225, 0.025) | 47 | 50 | 62 | 63 | 73 |
| 0.20 | 0.30 (0.250, 0.050) | 57 | 61 | 75 | 76 | 88 |

- **Why detecting $\Delta = 0.10$ at 80% power requires ~120–200 paired tasks:** Across realistic discordant rates $p_D \in [0.15, 0.25]$ (meaning 75%–85% of tasks either pass under both arms or fail under both arms), Connor's formula spans **116 to 194** tasks and the exact binomial McNemar test spans **122 to 207** tasks—matching the 120–200 range stated in [ROADMAP.md](../../ROADMAP.md#how-06-measures).
- **Contrast with unpaired designs:** An unpaired two-proportion z-test at $\alpha = 0.05$, 80% power requires **388 tasks per arm (776 total)** for $p_0 = 0.50 \to 0.60$, **356 per arm (712 total)** for $0.60 \to 0.70$, **294 per arm (588 total)** for $0.70 \to 0.80$, and **1,565 per arm (3,130 total)** for $\Delta = 0.05$ ($0.50 \to 0.55$).

## Confidence intervals: Wilson and Newcombe

### Single-arm Wilson score interval

For $k$ passes out of $N$ independent tasks ($\hat{p} = k/N$), the Wilson (1927, [doi:10.1080/01621459.1927.10502953](https://doi.org/10.1080/01621459.1927.10502953)) score interval at critical value $z = z_{1-\alpha/2}$ is:

```text
center = (p_hat + z^2 / (2*N)) / (1 + z^2 / N)
half   = (z / (1 + z^2 / N)) * sqrt( p_hat*(1 - p_hat)/N + z^2 / (4*N^2) )
CI     = [center - half, center + half]
```

Unlike the Wald interval ($\hat{p} \pm z\sqrt{\hat{p}(1-\hat{p})/N}$), the Wilson interval stays strictly within $[0, 1]$, remains non-degenerate when $\hat{p} \in \{0, 1\}$, and maintains coverage close to nominal 95% at small $N$.

Verified 95% Wilson intervals ($z = 1.9600$):

| $N$ | $\hat{p} = 0.50$ (95% CI) | Width | $\hat{p} = 0.80$ (95% CI) | Width |
| ---: | --- | ---: | --- | ---: |
| 20 | `[0.299, 0.701]` | 40.1 pp | `[0.584, 0.919]` | 33.5 pp |
| 30 | `[0.332, 0.668]` | 33.7 pp | `[0.627, 0.905]` | 27.8 pp |
| 50 | `[0.366, 0.634]` | 26.7 pp | `[0.670, 0.888]` | 21.8 pp |
| 100 | `[0.404, 0.596]` | 19.2 pp | `[0.711, 0.867]` | 15.5 pp |
| 150 | `[0.421, 0.579]` | 15.8 pp | `[0.729, 0.856]` | 12.7 pp |
| 200 | `[0.431, 0.569]` | 13.7 pp | `[0.739, 0.850]` | 11.0 pp |
| 500 | `[0.456, 0.544]` | 8.7 pp | `[0.763, 0.833]` | 7.0 pp |

### Paired-difference Newcombe hybrid score interval (Method 10)

For paired binary data $(a, b, c, d)$ with marginal Wilson bounds $[l_A, u_A]$ for $\hat{p}_A = (a+c)/N$ and $[l_B, u_B]$ for $\hat{p}_B = (a+b)/N$, Newcombe (1998, Method 10, [doi:10.1002/(sici)1097-0258(19981130)17:22<2635::aid-sim954>3.0.co;2-c](https://doi.org/10.1002/%28sici%291097-0258%2819981130%2917:22%3C2635::aid-sim954%3E3.0.co;2-c)) constructs a confidence interval for $\Delta = p_B - p_A$ by combining marginal Wilson half-widths with the continuity-adjusted paired correlation $\hat{\phi}$:

```text
phi_hat  = sign(a*d - b*c) * max(|a*d - b*c| - N/2, 0) / sqrt((a+b)*(c+d)*(a+c)*(b+d))
delta_lo = sqrt( (p_B - l_B)^2 - 2*phi_hat*(p_B - l_B)*(u_A - p_A) + (u_A - p_A)^2 )
delta_hi = sqrt( (u_B - p_B)^2 - 2*phi_hat*(u_B - p_B)*(p_A - l_A) + (p_A - l_A)^2 )
CI_pair  = [(p_B - p_A) - delta_lo, (p_B - p_A) + delta_hi]
```

Verified 95% Newcombe Method 10 intervals at $\hat{p}_A = 0.50, \hat{p}_B = 0.60$ ($\hat{\Delta} \approx +0.10$):

| $N$ | $p_D$ | Cell counts $(a, b, c, d)$ | $\hat{\Delta}$ | $\hat{\phi}$ | Newcombe 95% CI | Excludes 0? |
| ---: | ---: | --- | ---: | ---: | --- | --- |
| 50 | 0.20 | $(23, 8, 2, 17)$ | +0.120 | 0.577 | `[-0.005, +0.238]` | No |
| 100 | 0.20 | $(45, 15, 5, 35)$ | +0.100 | 0.592 | `[+0.012, +0.185]` | Yes |
| 150 | 0.20 | $(67, 23, 8, 52)$ | +0.100 | 0.585 | `[+0.028, +0.170]` | Yes |
| 200 | 0.20 | $(90, 30, 10, 70)$ | +0.100 | 0.602 | `[+0.039, +0.160]` | Yes |
| 150 | 0.30 | $(60, 30, 15, 45)$ | +0.100 | 0.395 | `[+0.013, +0.185]` | Yes |
| 200 | 0.30 | $(80, 40, 20, 60)$ | +0.100 | 0.398 | `[+0.024, +0.174]` | Yes |

## Four-arm factorial designs, multiplicity, and chained-task clustering

### 2×2 factorial structure and interaction sample size

A four-arm evaluation crossing two binary factors—for example, `00` (baseline), `10` (instructions only), `01` (checks only), and `11` (both)—on the same $N$ tasks defines three distinct contrast families:

- **Factor main effects:** e.g., $M_{\text{checks}} = \tfrac{1}{2}[(p_{01} - p_{00}) + (p_{11} - p_{10})]$.
- **Simple pairwise contrasts:** $\binom{4}{2} = 6$ pairs total, or **3** treatment-vs-baseline contrasts (`10 vs 00`, `01 vs 00`, `11 vs 00`).
- **Interaction contrast (synergy or redundancy):** $I = (p_{11} - p_{10}) - (p_{01} - p_{00}) = D_1 - D_0$, where $D_1 = s_{11} - s_{10}$ and $D_0 = s_{01} - s_{00}$.

Under uncorrelated paired contrasts with equal variance $\sigma_D^2 = \operatorname{Var}(D_1) = \operatorname{Var}(D_0)$:

- $\operatorname{Var}(M) = 0.5\,\sigma_D^2 / N$ (main effect),
- $\operatorname{Var}(D_1) = \sigma_D^2 / N$ (simple pairwise contrast: **2×** main-effect variance),
- $\operatorname{Var}(I) = 2\,\sigma_D^2 / N$ (interaction: **2×** simple-contrast variance and **4×** main-effect variance).

At $\sigma_D^2 = 0.19$ (corresponding to $p_D = 0.20, \Delta = 0.10$), $\alpha = 0.05$, and 80% power, detecting a 10-percentage-point effect requires **$N = 75$** for a main effect, **$N = 150$** for a simple pairwise contrast, and **$N = 299$** for an interaction of equal magnitude—matching the classical 4× interaction sample-size scaling proved for binary factorial designs in Leon & Heo (2009, [doi:10.1016/j.csda.2008.06.010](https://doi.org/10.1016/j.csda.2008.06.010)).

### Multiplicity control across arms

Testing $m$ hypotheses at unadjusted $\alpha = 0.05$ inflates the family-wise false-positive rate up to $1 - (1 - \alpha)^m$ (**14.3%** for $m = 3$ independent tests; **26.5%** for $m = 6$). Standard multiplicity procedures:

- **Holm-Bonferroni step-down (Holm 1979, *Scand. J. Stat.* 6(2):65–70):** Orders $p$-values $p_{(1)} \le \dots \le p_{(m)}$ and compares $p_{(j)}$ against $\alpha / (m - j + 1)$, stopping at the first failure to reject. Controls family-wise error rate (FWER) at $\le \alpha$ under arbitrary dependence with strictly higher power than plain Bonferroni ($\alpha/m$) for $j > 1$. As shown in the power table above, worst-case Bonferroni adjustment for $m = 3$ ($\alpha = 0.0167$) lifts Connor's $N$ at $\Delta = 0.10, p_D = 0.20$ from **155 to 207** (and to **240** for $m = 6, \alpha = 0.0083$).
- **Benjamini-Hochberg (1995, [doi:10.1111/j.2517-6161.1995.tb02031.x](https://doi.org/10.1111/j.2517-6161.1995.tb02031.x)):** Controls False Discovery Rate (FDR) rather than FWER via step-up thresholds $(j/m)q$.
- **Omnibus and stratified binary tests:** Cochran's $Q$ test generalizes McNemar's test to $k > 2$ matched binary arms; the Cochran-Mantel-Haenszel (CMH) test pools 2×2 tables across strata (used across models in Gloaguen et al., [arXiv:2602.11988v3](https://arxiv.org/abs/2602.11988), Table 3).

### Chained-task clustering and effective sample size

When tasks are chained—each stage building on the agent's earlier code—stage outcomes within the same chain are positively correlated (in FeatureArc, [arXiv:2610.37434v1](https://arxiv.org/abs/2610.37434), 72.9% of later-stage failures inherited defects from earlier stages). Treating $N$ chained stage tasks as independent overstates effective sample size by the Kish (1965) **design effect**:

```text
DEFF  = 1 + (m - 1) * rho
N_eff = N / DEFF
```

where $m$ is stages per chain and $\rho$ is the within-chain intraclass correlation (ICC). Required total stage tasks ($N = \lceil N_{\text{indep}} \times \mathrm{DEFF} \rceil$) and chains ($\lceil N / m \rceil$) for a base independent target of $N_{\text{indep}} = 168$ (exact McNemar 80% power at $\Delta = 0.10, p_D = 0.20$):

| Stages / chain ($m$) | ICC $\rho = 0.10$ (DEFF / $N$ / chains) | ICC $\rho = 0.20$ (DEFF / $N$ / chains) | ICC $\rho = 0.30$ (DEFF / $N$ / chains) |
| ---: | --- | --- | --- |
| 2 | 1.10 / 185 (93 chains) | 1.20 / 202 (101 chains) | 1.30 / 219 (110 chains) |
| 3 | 1.20 / 202 (68 chains) | 1.40 / 236 (79 chains) | 1.60 / 269 (90 chains) |
| 4 | 1.30 / 219 (55 chains) | 1.60 / 269 (68 chains) | 1.90 / 320 (80 chains) |
| 5 | 1.40 / 236 (48 chains) | 1.80 / 303 (61 chains) | 2.20 / 370 (74 chains) |

For valid inference on clustered paired differences, Miller ([arXiv:2411.00640v1](https://arxiv.org/abs/2411.00640), Section 4.2 and Appendix A) gives the cluster-robust paired standard error:

```text
SE_paired_clustered = (1 / N) * sqrt( sum_c sum_i sum_j (s_{B-A,i,c} - s_bar_{B-A}) * (s_{B-A,j,c} - s_bar_{B-A}) )
```

Resampling whole chains (cluster bootstrap) preserves the same within-chain dependence structure.

## Multi-run variance: `pass@k`, `pass^k`, temperature, and inference nondeterminism

### `pass@k` versus `pass^k`

Given $n$ independent trials per task with $c$ passing trials ($0 \le c \le n$):

- **`pass@k`** (Chen et al. 2021, [arXiv:2107.03374v2](https://arxiv.org/abs/2107.03374)): probability that **at least one** of $k$ independent trials succeeds. Unbiased estimator:
  `pass@k = 1 - C(n - c, k) / C(n, k)` (expectation $1 - (1 - p)^k$ under i.i.d. $\operatorname{Bernoulli}(p)$).
- **`pass^k`** (Yao et al. 2024, $\tau$-bench, [arXiv:2406.12045v1](https://arxiv.org/abs/2406.12045)): probability that **all $k$** independent trials succeed. Exact unbiased hypergeometric estimator:
  `pass^k = C(c, k) / C(n, k)` (expectation $p^k$ under i.i.d. $\operatorname{Bernoulli}(p)$).

In $\tau$-bench, GPT-4o passed `<50%` of tasks on single trials (`k = 1`) and fell below **25%** on `pass^8` in the retail domain. Anthropic's *"Demystifying evals for AI agents"* ([anthropic.com](https://www.anthropic.com/research/demystifying-evals-for-ai-agents), 2026-01-09) notes that `pass@k` and `pass^k` coincide at $k = 1$ and diverge sharply as $k$ grows:

| Per-trial $p$ | $k=1$ (`@1` / `^1`) | $k=3$ (`@3` / `^3`) | $k=5$ (`@5` / `^5`) | $k=8$ (`@8` / `^8`) | $k=10$ (`@10` / `^10`) |
| ---: | --- | --- | --- | --- | --- |
| 0.50 | 50.0% / 50.0% | 87.5% / 12.5% | 96.9% / 3.1% | 99.6% / 0.4% | 99.9% / 0.1% |
| 0.70 | 70.0% / 70.0% | 97.3% / 34.3% | 99.8% / 16.8% | 100.0% / 5.8% | 100.0% / 2.8% |
| 0.85 | 85.0% / 85.0% | 99.7% / 61.4% | 100.0% / 44.4% | 100.0% / 27.2% | 100.0% / 19.7% |
| 0.95 | 95.0% / 95.0% | 100.0% / 85.7% | 100.0% / 77.4% | 100.0% / 66.3% | 100.0% / 59.9% |

### Between-task versus within-task variance and resampling

By the law of total variance (Miller, [arXiv:2411.00640v1](https://arxiv.org/abs/2411.00640), Sections 3.1 and 5), running $K$ independent trials per task on $N$ tasks gives:

```text
Var(mu_hat) = ( Var(x) + E[sigma_i^2] / K ) / N
```

where $\operatorname{Var}(x)$ is between-task difficulty variance (immutable for a fixed task distribution) and $\mathbb{E}[\sigma_i^2]$ is expected within-task trial variance:

- Under uniform binary task difficulty $x \sim U[0, 1]$ ($\operatorname{Var}(x) = 1/12$, $\mathbb{E}[\sigma_i^2] = 1/6$), total variance scales by $(1 + 2/K)/3$ relative to $K = 1$: **$K = 2$** cuts variance by **1/3**, **$K = 4$** by **1/2**, **$K = 6$** by **5/9**, and resampling asymptotically caps at a **2/3** variance reduction as $K \to \infty$.
- Pooling $K \times N$ trial outcomes into a single binomial standard error treats repeated trials on the same task as independent draws and yields an inconsistent (understated) standard error; standard errors are computed across the $N$ task-level mean scores.
- For paired comparisons with $K_A$ and $K_B$ trials per task (Miller, Eq. 9–10):

```text
n = (z_{1 - alpha/2} + z_{1 - beta})^2 * (omega^2 + sigma_A^2 / K_A + sigma_B^2 / K_B) / delta^2
```

where $\omega^2 = \operatorname{Var}(x_A) + \operatorname{Var}(x_B) - 2\operatorname{Cov}(x_A, x_B)$. In Miller's worked example ($n = 198$, $\omega^2 = 1/9$, $\sigma_A^2 = \sigma_B^2 = 1/6$, $\alpha = 0.05$, 80% power), increasing $K_A = K_B$ from **1 to 10** lowers the Minimum Detectable Effect from **13.2% to 7.5%**.

### Sampling temperature and inference nondeterminism

- **Variance and bias shift at $T = 0$:** Miller ([arXiv:2411.00640v1](https://arxiv.org/abs/2411.00640), Section 3.3 *"Don't touch the thermostat!"*) shows analytically that collapsing temperature from $T = 1$ to $T = 0$ can **increase** between-task variance and shift expected accuracy:
  - If $x_{T=1} \sim U[0, 1]$ ($\operatorname{Var} = 1/12$), greedy rounding $x_{T=0} = \mathbf{1}\{x_{T=1} > 0.5\}$ turns $x$ into $\operatorname{Bernoulli}(1/2)$ with $\operatorname{Var} = 1/4$ (**3×** larger minimum variance).
  - If $x_{T=1} \sim U[1/3, 1]$, greedy rounding shifts the expected score from **$2/3$ to $3/4$** while increasing $\operatorname{Var}(x)$ from **$1/27$ to $3/16$** (**~5×** larger).
- **Non-determinism at $T = 0$ on production GPU servers:** He and Thinking Machines Lab ([thinkingmachines.ai](https://thinkingmachines.ai/blog/defeating-nondeterminism-in-llm-inference/), Sep 2025) demonstrated that LLM forward passes are run-to-run deterministic for fixed batch shapes, yet hosted APIs, vLLM, and SGLang produce non-identical outputs at $T = 0$ because fluctuating server load alters batch sizes and GPU kernels (RMSNorm split reductions, `split-k` / `stream-k` matmuls, and variable-layout attention KV-cache reductions) lack **batch invariance**. Substituting batch-invariant kernels (`thinking-machines-lab/batch-invariant-ops`) yielded **1,000/1,000** identical completions at roughly a **~20%** matmul slowdown.

## Cost, token, and wall-time parity controls

Empirical benchmark reports document six resource and configuration axes that confound capability measurements when unequal across arms:

| Control dimension | Documented confounding effect | Primary evidence |
| --- | --- | --- |
| **Model snapshot & reasoning effort** | Raising reasoning effort on one model (GPT-5.6 Luna) shifted solve rate from **73% → 86% → 89%** while raising 63-run cost from **$0.91 → $1.36 → $2.34**; effort labels do not map identically across model releases | Agents on Rails (2026-08-13, [field-reports.md](../agent-sdlc/field-reports.md#ruby-on-rails-foundation--agents-on-rails)); Osmani (2026-12-21, [practitioners.md](../agent-sdlc/practitioners.md#claude-code-team--instructions-harness-structure-verification-and-review)) |
| **Turn, step, and token budgets** | Context files added **+2.45 to +3.92** steps and **+20% to +23%** inference cost per task; individual Terminal-Bench 2.0 runs spanned minutes to **2 hours** and up to **~100M tokens** | Gloaguen et al. ([arXiv:2602.11988v3](https://arxiv.org/abs/2602.11988)); Merrill et al. ([arXiv:2601.11868v1](https://arxiv.org/abs/2601.11868)) |
| **Wall-clock & test-suite latency** | Slow test suites are invoked roughly **9 times per task**; slower models spent **82%** of wall time thinking and **18%** executing commands | Agents on Rails (2026-08-13, [field-reports.md](../agent-sdlc/field-reports.md#ruby-on-rails-foundation--agents-on-rails)) |
| **Prompt-cache state** | Warm prompt caches accounted for **97.5%** of local input tokens in Quixote's 21.05B-token build, altering reported USD cost by an order of magnitude relative to uncached runs | McKinney (2026-12-17, [field-reports.md](../agent-sdlc/field-reports.md#kenn-software-wes-mckinney--quixote)) |
| **Scaffold & tool parity** | Switching agent scaffold alone changed Gemini-2.5-Pro's Terminal-Bench 2.0 score by **17 percentage points** (OpenHands vs Terminus 2) | Merrill et al. ([arXiv:2601.11868v1](https://arxiv.org/abs/2601.11868), Section 4) |
| **Multi-metric Pareto reporting** | WarpBench evaluated models across correctness, quality, verbosity, and dollar cost ($2,130.57 sweep across 30 tasks), cutting median production cost/PR from **~$80 to ~$30** at unchanged merge rate | WarpBench (2026-09-02, [field-reports.md](../agent-sdlc/field-reports.md#warp--warpbench-and-warp-factories)) |

In paired multi-arm experiments, parity protocols pre-register identical wall-clock limits, turn/step caps, dollar/token caps, container CPU/memory allocations, model snapshot IDs, reasoning effort, and tool sets prior to the first run, and report pass rate alongside mean, median, and tail (e.g., P95) tokens (input, cached, output), USD cost, turns, and wall-clock time.

## Hidden-test isolation and anti-leakage controls

Published benchmark architectures isolate the grading oracle from the agent through five concrete mechanisms:

1. **Two-phase patch re-grading vs post-run test injection:**
   - *Patch extraction + fresh container* (SWE-bench, SWE-Bench Pro V2 [`v2/README.md`](https://github.com/scaleapi/SWE-bench_Pro-os/blob/main/v2/README.md)): extract only the agent's `git diff` from `/app`, discard the agent sandbox, apply the patch onto a clean base container image, and execute the hidden test patch so out-of-patch container edits cannot affect grading.
   - *Post-run test injection* (Terminal-Bench 2.0/2.1, [arXiv:2601.11868v1](https://arxiv.org/abs/2601.11868)): required when the task grades container/system state outside a git tree; test scripts are absent during agent execution and copied in only after the agent process terminates.
2. **Git-history and metadata sanitization:** SWE-Bench Pro V2 and SWE-Bench Pro Verified ([arXiv:2609.08149v3](https://arxiv.org/abs/2609.08149)) strip fixing commits, future tags, stray refs, reflogs, stashes, hooks, and task-identifying metadata from base containers—cutting local answer-file access from **103 to 0** tasks across 731 runs.
3. **Phase-scoped network isolation:** SWE-Bench Pro V2 configures `[agent] network_mode = "no-network"` (allowing only the model API endpoint via `--allow-agent-host`), blocking agents from fetching upstream commits or external solutions (`arXiv:2610.24206v2`; blocking leakage flipped **186** passes to failures for one model). LiveBench 2.0 aborts startup if the container can reach cloud credential metadata (`169.254.169.254`).
4. **Immutable check and review definitions:** Claude Code Review reads `REVIEW.md` exclusively from the base/default branch rather than the PR diff (Osmani, 2026-11-16, [practitioners.md](../agent-sdlc/practitioners.md#claude-code-team--instructions-harness-structure-verification-and-review)). External deleted-file checks detect agents clearing rule violations by deleting source files (Wynter, [arXiv:2611.29162v2](https://arxiv.org/abs/2611.29162)).
5. **Human audit of verdict samples:**
   - Anthropic ([anthropic.com](https://www.anthropic.com/research/demystifying-evals-for-ai-agents), 2026-01-09) reported Opus 4.5 initially scored **42%** on CORE-Bench due to rigid grading (`"96.12"` rejected vs `"96.124991…"`), ambiguous specifications, and non-reproducible stochastic tasks; correcting harness bugs and scaffold constraints moved the score to **95%**.
   - OpenAI's human audits identified **59.4%** flawed tests among audited SWE-bench Verified failures (2026-02-23) and **34.1%** broken tasks in SWE-bench Pro v1's public split (2026-07-08).

## Planted-bug sanity checks on grading harnesses

Before evaluating agents, harness verification suites run deterministic canary inputs to measure oracle soundness and environment flakiness:

| Canary check | Input | Expected oracle verdict | Defect class caught | Reference precedent |
| --- | --- | --- | --- | --- |
| **Null / empty patch (`nop`)** | Unmodified base repo | **0%** pass on `F2P` hidden tests | Vacuously passing tests, pre-existing fixes, broken exit-code handling | SWE-Bench Pro V2 `v2/GATE.md` (**0/642** passes) |
| **Reference / gold patch (`oracle`)** | Known-good solution script or PR diff | **100%** pass on `F2P` + `P2P` | Broken container images, missing packages, overly strict or stale tests | SWE-Bench Pro V2 `v2/GATE.md` (**642/642** passes); Terminal-Bench 2.0 oracle scripts |
| **Planted-bug mutant** | Reference patch with injected defect or feature deletion | **0%** pass (detected as failure) | Weak tests, missing feature-preservation checks, metrics that reward file deletion | Wynter ([arXiv:2611.29162v2](https://arxiv.org/abs/2611.29162)); `buggy` variant in [`decoy-harness.ts`](../../kits/typescript/templates/evals/decoy-harness.ts) |
| **Clean negative** | Correct code without the target defect | **100%** pass (0 false alarms) | Baseline false positives on ordinary code | `clean` variant in [`decoy-harness.ts`](../../kits/typescript/templates/evals/decoy-harness.ts); 5 clean controls in Wynter |
| **Look-alike decoy** | Superficially suspicious but correct code | **100%** pass (0 false alarms) | Pattern-matching heuristics crying wolf on safe idioms | `decoy` variant in [`decoy-harness.ts`](../../kits/typescript/templates/evals/decoy-harness.ts); [ROADMAP.md](../../ROADMAP.md#how-06-measures) |
| **Repeated oracle/nop runs** | $r \ge 2$ container runs of `oracle` and `nop` | Consistent verdicts; log infra retries | Flaky tests, timing sensitivity, sandbox startup failures | SWE-Bench Pro V2 `v2/GATE.md` (3/642 oracle and 3/642 `nop` Modal retries; 0 task failures) |
| **Empty-suite guard** | Zero cases passed to runner | Fail closed (`ok: false`) | Silent green CI when fixture discovery breaks | [`decoy-harness.ts`](../../kits/typescript/templates/evals/decoy-harness.ts) (`cases.length === 0` returns `ok: false`) |

## Multi-reviewer panel evaluation metrics

### Diff-level and finding-level classification metrics

Evaluating specialist reviewers (such as the five read-only reviewers in [agents/README.md](../../agents/README.md)) across labeled **buggy**, **clean**, and **decoy** diffs uses standard binary classification quantities:

| Metric | Formula | What it measures |
| --- | --- | --- |
| **True Positive Rate (TPR / Recall / Sensitivity)** | $\mathrm{TP} / (\mathrm{TP} + \mathrm{FN})$ | Fraction of planted or known bugs flagged by the reviewer |
| **False Positive Rate (FPR)** | $\mathrm{FP} / (\mathrm{FP} + \mathrm{TN})$ | Fraction of defect-free diffs falsely flagged; tracked separately on **clean** diffs (`cleanFalsePositiveRate`) and look-alike **decoy** diffs (`decoyFalsePositiveRate`) as in [`decoy-harness.ts`](../../kits/typescript/templates/evals/decoy-harness.ts) |
| **Specificity (TNR)** | $1 - \mathrm{FPR} = \mathrm{TN} / (\mathrm{FP} + \mathrm{TN})$ | Fraction of defect-free diffs correctly approved |
| **Precision (PPV)** | $\mathrm{TP} / (\mathrm{TP} + \mathrm{FP})$ | Share of emitted findings that correspond to real defects (complementary to **False Discovery Rate**, $\mathrm{FDR} = 1 - \mathrm{PPV}$) |
| **$F_\beta$ score** | $(1 + \beta^2)\,\mathrm{PPV}\cdot\mathrm{TPR} / (\beta^2\,\mathrm{PPV} + \mathrm{TPR})$ | Weighted harmonic mean ($\beta = 1$ balanced; $\beta = 0.5$ weights precision 2×; $\beta = 2$ weights recall 2×) |
| **Matthews Correlation Coefficient (MCC)** | $(\mathrm{TP}\cdot\mathrm{TN} - \mathrm{FP}\cdot\mathrm{FN}) / \sqrt{(\mathrm{TP}+\mathrm{FP})(\mathrm{TP}+\mathrm{FN})(\mathrm{TN}+\mathrm{FP})(\mathrm{TN}+\mathrm{FN})}$ | Balanced single scalar in $[-1, +1]$ invariant to class imbalance (Matthews 1975, [doi:10.1016/0005-2795(75)90109-9](https://doi.org/10.1016/0005-2795%2875%2990109-9)) |

- **Unannotated true positives in historical PR benchmarks:** In `c-CRAB` ([arXiv:2603.23448v3](https://arxiv.org/abs/2603.23448)), automated reviewers posted **1.8 to 7.3** comments/PR compared with **1.3** ground-truth human comments/PR; comments flagging real defects that human reviewers did not mention appear as false positives unless evaluated against planted ground truth or adjudicated by humans.

### Severity calibration

When reviewers assign severity tiers (for example, `blocking`, `high`, `medium`, `low`, `nit`) or confidence probabilities:

- **Expected Calibration Error (ECE):** Guo et al. (2017, [arXiv:1706.04599v2](https://arxiv.org/abs/1706.04599)) partitions predictions into $B$ confidence bins: $\mathrm{ECE} = \sum_{b=1}^{B} \frac{n_b}{N} |\operatorname{acc}(b) - \operatorname{conf}(b)|$.
- **Brier score:** Proper scoring rule for binary probabilities, $\mathrm{BS} = \frac{1}{N}\sum_{i=1}^{N}(p_i - y_i)^2$ (Brier 1950, [doi:10.1175/1520-0493(1950)078<0001:vofeit>2.0.co;2](https://doi.org/10.1175/1520-0493%281950%29078%3C0001:vofeit%3E2.0.co;2)).
- **Ordinal severity agreement:** Weighted Cohen's $\kappa_w$ with linear or quadratic disagreement weights (Cohen 1968, [doi:10.1037/h0026256](https://doi.org/10.1037/h0026256)), Spearman rank correlation $\rho$, and tier-by-tier confusion matrices separating **under-severity misses** (a blocking bug labeled `nit`) from **over-severity inflation** (a `nit` labeled `blocking`, causing review churn—Claude Code's `REVIEW.md` explicitly caps style/naming nits at five after one PR went through >50 overnight review rounds; Hallie, 2026-12-16, [practitioners.md](../agent-sdlc/practitioners.md#claude-code-team--instructions-harness-structure-verification-and-review)).

### Inter-reviewer overlap and panel aggregation

- **Finding-set overlap (two reviewers $R_1, R_2$):**
  - Jaccard index: $J(R_1, R_2) = |R_1 \cap R_2| / |R_1 \cup R_2|$.
  - Dice–Sørensen coefficient: $2|R_1 \cap R_2| / (|R_1| + |R_2|)$.
  - Unique-bug yield of reviewer $j$: $|\text{TP}_j \setminus \bigcup_{k \ne j} \text{TP}_k|$ (measures non-redundant coverage contributed by each specialist).
- **Chance-corrected inter-rater agreement:**
  - *Cohen's $\kappa$* (Cohen 1960, [doi:10.1177/001316446002000104](https://doi.org/10.1177/001316446002000104)): 2 reviewers, nominal labels ($\kappa = (p_o - p_e)/(1 - p_e)$).
  - *Fleiss' $\kappa$* (Fleiss 1971, [doi:10.1037/h0031619](https://doi.org/10.1037/h0031619)): $m \ge 2$ reviewers, nominal labels, complete ratings.
  - *Krippendorff's $\alpha$* (Krippendorff 2004/2011): $m \ge 2$ reviewers, supports missing ratings (such as trigger-routed specialist reviewers that only run on matching diffs) and nominal, ordinal, or interval severity scales.
- **Aggregation trade-off ($k$-of-$m$ voting vs OR-union):** For a panel of $m = 5$ **independent** reviewers each having single-reviewer $(\mathrm{TPR}, \mathrm{FPR})$, requiring at least $k$ reviewers to flag a diff yields exact binomial probabilities $\sum_{j=k}^{m}\binom{m}{j}p^j(1-p)^{m-j}$:

| Single reviewer (TPR, FPR) | OR-union ($\ge 1$-of-5) TPR / FPR | Quorum ($\ge 2$-of-5) TPR / FPR | Majority ($\ge 3$-of-5) TPR / FPR |
| --- | --- | --- | --- |
| `(0.60, 0.05)` | 0.990 / 0.2262 | 0.913 / 0.0226 | 0.683 / 0.0012 |
| `(0.70, 0.10)` | 0.998 / 0.4095 | 0.969 / 0.0815 | 0.837 / 0.0086 |
| `(0.50, 0.02)` | 0.969 / 0.0961 | 0.812 / 0.0038 | 0.500 / 0.0001 |

Under OR-union ($\ge 1$-of-5), a 5% per-reviewer false-positive rate compounds to **22.6%** across the panel (4.5× single-reviewer FPR), while a 10% per-reviewer FPR compounds to **41.0%**. When panel members share a base model or prompt template, positive error correlation lowers realized OR-union recall below the independent-binomial upper bound while raising correlated false-positive agreement under $\ge 2$-of-5 and majority rules.
