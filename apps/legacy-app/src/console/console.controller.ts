import { Controller, Get, Header } from '@nestjs/common';

@Controller()
export class RootConsoleController {
    @Get()
    @Header('content-type', 'text/html; charset=utf-8')
    getRootConsole(): string {
        return renderConsoleHtml();
    }
}

@Controller('console')
export class ConsoleController {
    @Get()
    @Header('content-type', 'text/html; charset=utf-8')
    getConsole(): string {
        return renderConsoleHtml();
    }
}

/**
 * 最小运营控制台：绑定 GET /api/analysis/:jobId/console，
 * 明确拆分 official usage 与 payable prepaid debit，禁止单行模糊总价文案。
 */
function renderConsoleHtml(): string {
    return `<!doctype html>
<html lang="en">
    <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>AI Workflow Console</title>
        <style>
            body {
                margin: 0;
                background: #f5f7f8;
                color: #17202a;
                font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
            }

            main {
                max-width: 960px;
                margin: 0 auto;
                padding: 32px 20px;
            }

            header {
                display: flex;
                align-items: flex-start;
                justify-content: space-between;
                gap: 24px;
                margin-bottom: 24px;
            }

            .eyebrow {
                margin: 0 0 4px;
                color: #5f6f77;
            }

            .grid {
                display: grid;
                grid-template-columns: repeat(2, minmax(0, 1fr));
                gap: 16px;
            }

            section {
                border: 1px solid #dde5e8;
                border-radius: 8px;
                background: white;
                padding: 20px;
            }

            .wide {
                grid-column: 1 / -1;
            }

            dl {
                display: grid;
                grid-template-columns: minmax(160px, 1fr) 2fr;
                gap: 10px 16px;
            }

            dt {
                color: #5f6f77;
            }

            dd {
                margin: 0;
                font-weight: 600;
            }

            code {
                background: #eef3f5;
                padding: 2px 5px;
                border-radius: 4px;
            }

            .muted {
                color: #5f6f77;
                font-weight: 400;
            }

            form.row {
                display: flex;
                flex-wrap: wrap;
                gap: 8px;
                align-items: end;
                margin-bottom: 16px;
            }

            label {
                display: flex;
                flex-direction: column;
                gap: 4px;
                font-size: 14px;
                color: #5f6f77;
            }

            input {
                min-width: 220px;
                padding: 8px 10px;
                border: 1px solid #cfd8dc;
                border-radius: 6px;
                font: inherit;
                color: #17202a;
            }

            button {
                padding: 8px 14px;
                border: 1px solid #17202a;
                border-radius: 6px;
                background: #17202a;
                color: #fff;
                font: inherit;
                cursor: pointer;
            }

            button.secondary {
                background: #fff;
                color: #17202a;
            }

            button:disabled {
                opacity: 0.5;
                cursor: not-allowed;
            }

            [role="status"] {
                min-height: 1.25em;
                margin-bottom: 12px;
            }

            .status-pill {
                display: inline-block;
                padding: 2px 8px;
                border-radius: 4px;
                background: #eef3f5;
                font-weight: 600;
                text-transform: lowercase;
            }

            @media (max-width: 720px) {
                header,
                .grid,
                dl {
                    display: block;
                }

                section {
                    margin-top: 16px;
                }

                dt {
                    margin-top: 12px;
                }
            }
        </style>
    </head>
    <body>
        <main>
            <header>
                <div>
                    <p class="eyebrow">Acme Team</p>
                    <h1>AI Workflow Console</h1>
                </div>
                <p class="muted">Contract-backed ops surface for one analysis job path.</p>
            </header>

            <section class="wide" aria-labelledby="controls-heading">
                <h2 id="controls-heading">Job controls</h2>
                <p id="banner" role="status" aria-live="polite" class="muted">Empty — load a job id or create a new analysis job.</p>
                <form class="row" id="load-form">
                    <label>
                        Job id
                        <input id="job-id" name="jobId" type="text" autocomplete="off" required placeholder="existing job uuid">
                    </label>
                    <button type="submit">Load job</button>
                    <button type="button" class="secondary" id="refresh-btn" disabled>Refresh</button>
                </form>
                <form class="row" id="create-form">
                    <label>
                        User id
                        <input id="user-id" name="userId" type="text" value="acme-team" required>
                    </label>
                    <label>
                        CSV / data URL
                        <input id="data-url" name="dataUrl" type="url" value="https://example.com/acme-qbr.csv" required>
                    </label>
                    <button type="submit">Create analysis job</button>
                </form>
                <p class="muted">Fetched at: <span id="fetched-at">never</span>. Stale if you navigated away without refresh.</p>
            </section>

            <div class="grid">
                <section aria-labelledby="job-heading">
                    <h2 id="job-heading">Analysis job</h2>
                    <dl>
                        <dt>Job id</dt>
                        <dd id="field-job-id" class="muted">—</dd>
                        <dt>Status</dt>
                        <dd><span id="field-status" class="status-pill muted">empty</span></dd>
                        <dt>Latest update</dt>
                        <dd id="field-updated" class="muted">—</dd>
                        <dt>Retry</dt>
                        <dd id="field-retry" class="muted">—</dd>
                        <dt>Idempotency key</dt>
                        <dd id="field-idempotency" class="muted">—</dd>
                    </dl>
                </section>
                <section aria-labelledby="cost-heading">
                    <h2 id="cost-heading">Usage and cost</h2>
                    <dl>
                        <dt id="label-official">Official usage cost</dt>
                        <dd id="field-official" class="muted" aria-labelledby="label-official">—</dd>
                        <dt id="label-payable">Payable prepaid debit</dt>
                        <dd id="field-payable" class="muted" aria-labelledby="label-payable">—</dd>
                        <dt id="label-multiplier">Team prepaid multiplier</dt>
                        <dd id="field-multiplier" class="muted" aria-labelledby="label-multiplier">—</dd>
                    </dl>
                    <p class="muted">These are two different concepts. Do not read official usage as wallet debit.</p>
                </section>
                <section class="wide" aria-labelledby="result-heading">
                    <h2 id="result-heading">Reviewed AI result</h2>
                    <p id="field-result">Customer-visible insight appears only for complete jobs.</p>
                    <p id="field-confidence" class="muted"></p>
                    <p class="muted">Raw prompts, provider balances, credentials, and routing weights must not be exposed here.</p>
                </section>
            </div>
        </main>
        <script>
            (function () {
                var banner = document.getElementById('banner');
                var jobIdInput = document.getElementById('job-id');
                var refreshBtn = document.getElementById('refresh-btn');
                var fetchedAt = document.getElementById('fetched-at');
                var pollTimer = null;
                var lastJobId = '';

                function centsToDollars(cents) {
                    return '$' + (Number(cents) / 100).toFixed(2);
                }

                function setBanner(text) {
                    banner.textContent = text;
                }

                function clearPoll() {
                    if (pollTimer) {
                        clearInterval(pollTimer);
                        pollTimer = null;
                    }
                }

                function maybePoll(status) {
                    clearPoll();
                    if (status === 'queued' || status === 'running' || status === 'retrying') {
                        pollTimer = setInterval(function () {
                            if (lastJobId) {
                                loadJob(lastJobId, true);
                            }
                        }, 2500);
                    }
                }

                function renderEmpty() {
                    document.getElementById('field-job-id').textContent = '—';
                    document.getElementById('field-status').textContent = 'empty';
                    document.getElementById('field-status').className = 'status-pill muted';
                    document.getElementById('field-updated').textContent = '—';
                    document.getElementById('field-retry').textContent = '—';
                    document.getElementById('field-idempotency').textContent = '—';
                    document.getElementById('field-official').textContent = '—';
                    document.getElementById('field-payable').textContent = '—';
                    document.getElementById('field-multiplier').textContent = '—';
                    document.getElementById('label-official').textContent = 'Official usage cost';
                    document.getElementById('label-payable').textContent = 'Payable prepaid debit';
                    document.getElementById('field-result').textContent = 'Customer-visible insight appears only for complete jobs.';
                    document.getElementById('field-confidence').textContent = '';
                    refreshBtn.disabled = true;
                }

                function renderJob(job) {
                    lastJobId = job.id;
                    jobIdInput.value = job.id;
                    refreshBtn.disabled = false;
                    fetchedAt.textContent = new Date().toISOString();

                    document.getElementById('field-job-id').textContent = job.id;
                    var statusEl = document.getElementById('field-status');
                    statusEl.textContent = job.status;
                    statusEl.className = 'status-pill';

                    document.getElementById('field-updated').textContent = job.updatedAt || '—';

                    var retryText = job.retry && job.retry.canRetry
                        ? 'Retry recommended. Reuse the idempotency key; do not create a second billable job.'
                        : 'Retry not recommended for this status.';
                    if (job.retry && job.retry.lastError) {
                        retryText += ' Last error: ' + job.retry.lastError;
                    }
                    document.getElementById('field-retry').textContent = retryText;
                    document.getElementById('field-idempotency').innerHTML = '<code>' + (job.retry && job.retry.idempotencyKey ? job.retry.idempotencyKey : '—') + '</code>';

                    // 标签必须来自 API 合同，禁止单行模糊总价文案
                    var officialLabel = (job.usage && job.usage.officialUsageCostLabel) || 'Official usage cost';
                    var payableLabel = (job.usage && job.usage.payablePrepaidDebitLabel) || 'Payable prepaid debit';
                    document.getElementById('label-official').textContent = officialLabel;
                    document.getElementById('label-payable').textContent = payableLabel;

                    // 计费快照未持久化时不展示金额，避免 queued 任务显示 $100/$40 误导客户
                    if (job.usage && job.usage.snapshotAvailable) {
                        document.getElementById('field-official').textContent = centsToDollars(job.usage.officialUsageCostCents);
                        document.getElementById('field-payable').textContent = centsToDollars(job.usage.payablePrepaidDebitCents);
                        document.getElementById('field-multiplier').textContent = String(job.usage.prepaidMultiplier);
                    } else {
                        document.getElementById('field-official').textContent = 'Pending billing snapshot';
                        document.getElementById('field-payable').textContent = 'Pending billing snapshot';
                        document.getElementById('field-multiplier').textContent = '—';
                    }

                    if (job.status === 'complete' && job.reviewedResult) {
                        document.getElementById('field-result').textContent = job.reviewedResult.summary;
                        document.getElementById('field-confidence').textContent =
                            'Confidence: ' + job.reviewedResult.confidence +
                            (job.reviewedResult.reviewedAt ? ' · Reviewed at ' + job.reviewedResult.reviewedAt : '');
                    } else {
                        document.getElementById('field-result').textContent =
                            (job.reviewedResult && job.reviewedResult.summary) ||
                            'No reviewed AI result is available yet.';
                        document.getElementById('field-confidence').textContent = '';
                    }

                    maybePoll(job.status);
                }

                function loadJob(jobId, silent) {
                    if (!silent) {
                        setBanner('Loading job ' + jobId + '…');
                    }
                    return fetch('/api/analysis/' + encodeURIComponent(jobId) + '/console')
                        .then(function (res) {
                            if (!res.ok) {
                                return res.text().then(function (body) {
                                    throw new Error('HTTP ' + res.status + (body ? ': ' + body : ''));
                                });
                            }
                            return res.json();
                        })
                        .then(function (job) {
                            renderJob(job);
                            setBanner('Loaded console contract for job ' + job.id + ' (status: ' + job.status + ').');
                        })
                        .catch(function (err) {
                            clearPoll();
                            setBanner('Error: ' + (err && err.message ? err.message : String(err)));
                        });
                }

                document.getElementById('load-form').addEventListener('submit', function (event) {
                    event.preventDefault();
                    loadJob(jobIdInput.value.trim(), false);
                });

                refreshBtn.addEventListener('click', function () {
                    if (lastJobId) {
                        loadJob(lastJobId, false);
                    }
                });

                document.getElementById('create-form').addEventListener('submit', function (event) {
                    event.preventDefault();
                    setBanner('Creating analysis job…');
                    clearPoll();
                    var payload = {
                        userId: document.getElementById('user-id').value.trim(),
                        dataUrl: document.getElementById('data-url').value.trim()
                    };
                    fetch('/api/analysis', {
                        method: 'POST',
                        headers: { 'content-type': 'application/json' },
                        body: JSON.stringify(payload)
                    })
                        .then(function (res) {
                            if (!res.ok) {
                                return res.text().then(function (body) {
                                    throw new Error('HTTP ' + res.status + (body ? ': ' + body : ''));
                                });
                            }
                            return res.json();
                        })
                        .then(function (created) {
                            setBanner('Created job ' + created.jobId + '. Loading console contract…');
                            return loadJob(created.jobId, false);
                        })
                        .catch(function (err) {
                            setBanner('Create failed: ' + (err && err.message ? err.message : String(err)));
                        });
                });

                renderEmpty();

                var params = new URLSearchParams(window.location.search);
                var initialJobId = params.get('jobId');
                if (initialJobId) {
                    jobIdInput.value = initialJobId;
                    loadJob(initialJobId, false);
                }
            })();
        </script>
    </body>
</html>`;
}
