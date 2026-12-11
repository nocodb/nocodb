import { nanoid } from 'nanoid';
import { ncTrace } from '~/helpers/ncTrace';
import { isProfilerEnabled } from '~/helpers/profilerEnabled';

export { isProfilerEnabled };

export class Profiler {
  protected constructor(
    protected info: {
      id: string;
      suffix?: string;
    },
  ) {
    this.isEnabled = isProfilerEnabled(info.id);
    if (ncTrace.enabled) this.stages = { t0: performance.now(), marks: [] };

    if (this.isEnabled) {
      console.time(this.getInfoId());
      console.timeLog(this.getInfoId(), 'start');
    }
  }

  getInfoId() {
    return [this.info.id, this.info.suffix].filter((k) => k).join('_');
  }
  isEnabled = false;

  // Stage timings for the trace, kept only while tracing is on.
  private stages?: { t0: number; marks: Array<[string, number]> };

  private markStage(message = 'log') {
    if (!this.stages) return;
    const now = performance.now();
    const done = this.stages.marks.reduce((sum, [, ms]) => sum + ms, 0);
    this.stages.marks.push([message, now - this.stages.t0 - done]);
  }

  log(message?: string) {
    this.markStage(message);
    if (this.isEnabled) {
      console.timeLog(this.getInfoId(), message);
    }
  }

  end() {
    if (this.stages) {
      const { t0, marks } = this.stages;
      this.stages = undefined;
      ncTrace.recordStages(
        `profiler ${this.info.id}`,
        performance.now() - t0,
        marks,
      );
    }
    if (this.isEnabled) {
      console.timeEnd(this.getInfoId());
    }
  }

  static start(id: string) {
    return new Profiler({ id: id, suffix: nanoid(3) });
  }
}
