import type { AnalysisJob } from './types';

/** 单次分析任务的官方标价（美分），对应 ticket 中的 $100.00 */
export const OFFICIAL_USAGE_COST_CENTS = 10000;

/** Acme Team 预付套餐倍率 */
export const TEAM_PREPAID_MULTIPLIER = 0.4;

/** Worker 完成时写入 Mongo 的计费快照字段 */
export interface BillingSnapshot {
    officialUsageCostCents: number;
    payablePrepaidDebitCents: number;
    prepaidMultiplier: number;
}

/**
 * 生成团队预付套餐下的计费快照。
 * payable = round(official × multiplier)，与 ticket 算术一致（100 × 0.4 = 40）。
 */
export function createTeamBillingSnapshot(): BillingSnapshot {
    const official = OFFICIAL_USAGE_COST_CENTS;
    return {
        officialUsageCostCents: official,
        payablePrepaidDebitCents: Math.round(official * TEAM_PREPAID_MULTIPLIER),
        prepaidMultiplier: TEAM_PREPAID_MULTIPLIER,
    };
}

/** 判断 job 是否已持久化完整计费快照（三个字段缺一不可） */
export function hasBillingSnapshot(
    job: Pick<AnalysisJob, 'officialUsageCostCents' | 'payablePrepaidDebitCents' | 'prepaidMultiplier'>,
): boolean {
    return (
        job.officialUsageCostCents !== undefined &&
        job.payablePrepaidDebitCents !== undefined &&
        job.prepaidMultiplier !== undefined
    );
}
