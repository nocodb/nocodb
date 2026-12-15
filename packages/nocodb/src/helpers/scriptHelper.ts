import type { Knex } from 'knex';
import type { NcContext } from 'nocodb-sdk';
import Noco from '~/Noco';

export interface BaseSchemaOptions {
  tableIds?: string[];
}

export class BaseSchema {
  static async get(
    _context: NcContext,
    _options: BaseSchemaOptions = {},
    _ncMeta = Noco.ncMeta,
  ): Promise<any> {
    // Not Implemented
  }

  static async tableIds(
    _context: NcContext,
    _ncMeta = Noco.ncMeta,
  ): Promise<string[]> {
    return [];
  }
}

export async function getBaseSchema(
  _context: NcContext,
  _options: BaseSchemaOptions = {},
  _ncMeta = Noco.ncMeta,
) {
  // Not Implemented
}

export async function invalidateBaseSchema(
  _context: NcContext,
  _ncMeta?: { knexConnection?: Knex | Knex.Transaction },
) {
  // Not Implemented
}
