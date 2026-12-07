import { nanoid } from 'nanoid';
import { match } from 'minimatch';

// ENABLE_PROFILER: comma-separated globs of profiler ids; `*` is every id but `DEBUG:*`.
export function isProfilerEnabled(id: string) {
  const keys = process.env.ENABLE_PROFILER;
  if (!keys) return false;
  return keys
    .split(',')
    .map((k) => k.trim())
    .some((k) =>
      k === '*' ? !id.startsWith('DEBUG:') : match([id], k).length > 0,
    );
}

export class Profiler {
  protected constructor(
    protected info: {
      id: string;
      suffix?: string;
    },
  ) {
    this.isEnabled = isProfilerEnabled(info.id);

    if (this.isEnabled) {
      console.time(this.getInfoId());
      console.timeLog(this.getInfoId(), 'start');
    }
  }

  getInfoId() {
    return [this.info.id, this.info.suffix].filter((k) => k).join('_');
  }
  isEnabled = false;

  log(message?: string) {
    if (this.isEnabled) {
      console.timeLog(this.getInfoId(), message);
    }
  }

  end() {
    if (this.isEnabled) {
      console.timeEnd(this.getInfoId());
    }
  }

  static start(id: string) {
    return new Profiler({ id: id, suffix: nanoid(3) });
  }
}
