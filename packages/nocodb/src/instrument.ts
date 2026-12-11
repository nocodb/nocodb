import dotenv from 'dotenv';
import * as Sentry from '@sentry/node';
import { packageInfo } from '~/utils/packageVersion';
import { redactErrorEvent } from '~/utils/errorRedaction';
import { ncTrace } from '~/helpers/ncTrace';

// Before reading NC_TRACE / NC_SENTRY_DSN: Noco.ts loads .env only after this module runs.
dotenv.config();

if (process.env.NC_SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.NC_SENTRY_DSN,
    debug: false,
    environment: process.env.NC_SENTRY_ENVIRONMENT || process.env.NODE_ENV,
    release: packageInfo.version,
    beforeSend: (event) => redactErrorEvent(event),
    ...ncTrace.sentryOptions(),
  });
}

ncTrace.init({ sentry: !!process.env.NC_SENTRY_DSN });
