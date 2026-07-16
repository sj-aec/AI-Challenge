import { Injectable, Logger } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import type { AnalysisRequestedEvent } from '@senior-challenge/shared-types';

// 与 worker 共用仓库根目录 local-queue，避免 pnpm filter 下 cwd 不同导致事件写丢
const QUEUE_DIR =
    process.env.LOCAL_QUEUE_DIR ?? path.resolve(process.cwd(), '../../local-queue');

/**
 * Message Queue service - simulates SQS for local development.
 * In production, this would use AWS SQS SDK.
 */
@Injectable()
export class MessageQueueService {
    private readonly logger = new Logger(MessageQueueService.name);

    constructor() {
        // Ensure queue directory exists
        if (!fs.existsSync(QUEUE_DIR)) {
            fs.mkdirSync(QUEUE_DIR, { recursive: true });
        }
        this.logger.log(`Local queue directory: ${QUEUE_DIR}`);
    }

    /**
     * Publishes an event to the message queue.
     * In local dev, this writes to a file that the worker will poll.
     */
    async publishEvent(event: AnalysisRequestedEvent): Promise<void> {
        const filename = `${event.jobId}-${Date.now()}.json`;
        const filepath = path.join(QUEUE_DIR, filename);

        fs.writeFileSync(filepath, JSON.stringify(event, null, 2));
        this.logger.log(`📤 Published event: ${event.eventType} -> ${filename}`);
    }
}
