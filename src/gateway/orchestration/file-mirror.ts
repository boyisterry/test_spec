import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import type { GoalSnapshot, OrchestrationEventRecord, OrchestrationPlanRecord } from './types.js';

export class OrchestrationFileMirror {
  goalRoot(workDir: string, goalId: string): string {
    return path.join(workDir, '.testspec', 'orchestration', goalId);
  }

  async writeSnapshot(snapshot: GoalSnapshot): Promise<void> {
    const root = this.goalRoot(snapshot.goal.workDir, snapshot.goal.id);
    await this.writeJsonAtomic(path.join(root, 'goal.snapshot.json'), snapshot);
  }

  async writePlan(workDir: string, plan: OrchestrationPlanRecord): Promise<void> {
    const filename = `revision-${String(plan.revision).padStart(3, '0')}.json`;
    await this.writeJsonAtomic(path.join(this.goalRoot(workDir, plan.goalId), 'plans', filename), plan);
  }

  async appendEvent(workDir: string, event: OrchestrationEventRecord): Promise<void> {
    const target = path.join(this.goalRoot(workDir, event.goalId), 'events.ndjson');
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.appendFile(target, `${JSON.stringify(event)}\n`, 'utf-8');
  }

  private async writeJsonAtomic(target: string, value: unknown): Promise<void> {
    await fs.mkdir(path.dirname(target), { recursive: true });
    const temporary = `${target}.${process.pid}.tmp`;
    await fs.writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf-8');
    await fs.rename(temporary, target);
  }
}
