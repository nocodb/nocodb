import { LookupHelper } from './Lookup';
import { ColumnHelper } from '../column-helper';
import { SeparatorType } from '../utils';
import { ComputedTypePasteError } from '~/lib/error';
import UITypes from '~/lib/UITypes';
import { RelationTypes } from '~/lib/globals';
import {
  ColumnType,
  LinkToAnotherRecordType,
  LookupType,
  TableType,
} from '~/lib/Api';

describe('LookupHelper', () => {
  const helper = new LookupHelper();

  describe('serializeValue', () => {
    describe('when serializeSearchQuery is false', () => {
      it('throws ComputedTypePasteError for normal paste', () => {
        const params = {
          isMultipleCellPaste: false,
          serializeSearchQuery: false,
          col: {} as ColumnType,
        } as any;

        expect(() => helper.serializeValue('some value', params)).toThrow(
          ComputedTypePasteError
        );
      });

      it('returns undefined for multiple cell paste', () => {
        const params = {
          isMultipleCellPaste: true,
          serializeSearchQuery: false,
          col: {} as ColumnType,
        } as any;

        expect(helper.serializeValue('some value', params)).toBeUndefined();
      });
    });

    describe('when serializeSearchQuery is true', () => {
      it('returns null for null value', () => {
        const params = {
          serializeSearchQuery: true,
          col: {} as ColumnType,
        } as any;

        expect(helper.serializeValue(null, params)).toBeNull();
      });

      it('returns null for undefined value', () => {
        const params = {
          serializeSearchQuery: true,
          col: {} as ColumnType,
        } as any;

        expect(helper.serializeValue(undefined, params)).toBeNull();
      });

      it('returns null for empty string', () => {
        const params = {
          serializeSearchQuery: true,
          col: {} as ColumnType,
        } as any;

        expect(helper.serializeValue('', params)).toBeNull();
      });

      it('returns value when child column is not found', () => {
        const lookupColumn: ColumnType = {
          id: 'col1',
          uidt: UITypes.Lookup,
          colOptions: {
            fk_relation_column_id: 'rel_col1',
            fk_lookup_column_id: 'lookup_col1',
          } as LookupType,
        } as ColumnType;

        const relationColumn: ColumnType = {
          id: 'rel_col1',
          uidt: UITypes.LinkToAnotherRecord,
          colOptions: {
            fk_related_model_id: 'related_table_id',
          } as LinkToAnotherRecordType,
        } as ColumnType;

        const meta: TableType = {
          id: 'table1',
          base_id: 'base1',
          columns: [lookupColumn, relationColumn],
        } as TableType;

        const relatedMeta: TableType = {
          id: 'related_table_id',
          base_id: 'base1',
          columns: [], // No child column with matching id
        } as TableType;

        const params = {
          serializeSearchQuery: true,
          col: lookupColumn,
          meta,
          metas: {
            'base1:related_table_id': relatedMeta,
          },
        } as any;

        expect(helper.serializeValue('test value', params)).toBe('test value');
      });

      it('serializes single value using child column helper (SingleLineText)', () => {
        const childColumn: ColumnType = {
          id: 'child_col1',
          uidt: UITypes.SingleLineText,
        } as ColumnType;

        const lookupColumn: ColumnType = {
          id: 'col1',
          uidt: UITypes.Lookup,
          colOptions: {
            fk_relation_column_id: 'rel_col1',
            fk_lookup_column_id: 'child_col1',
          } as LookupType,
        } as ColumnType;

        const relationColumn: ColumnType = {
          id: 'rel_col1',
          uidt: UITypes.LinkToAnotherRecord,
          colOptions: {
            fk_related_model_id: 'related_table_id',
          } as LinkToAnotherRecordType,
        } as ColumnType;

        const meta: TableType = {
          id: 'table1',
          base_id: 'base1',
          columns: [lookupColumn, relationColumn],
        } as TableType;

        const relatedMeta: TableType = {
          id: 'related_table_id',
          base_id: 'base1',
          columns: [childColumn],
        } as TableType;

        const params = {
          serializeSearchQuery: true,
          col: lookupColumn,
          meta,
          metas: {
            'base1:related_table_id': relatedMeta,
          },
        } as any;

        expect(helper.serializeValue('test value', params)).toBe('test value');
      });

      it('serializes array values using child column helper and joins with comma', () => {
        const childColumn: ColumnType = {
          id: 'child_col1',
          uidt: UITypes.SingleLineText,
        } as ColumnType;

        const lookupColumn: ColumnType = {
          id: 'col1',
          uidt: UITypes.Lookup,
          colOptions: {
            fk_relation_column_id: 'rel_col1',
            fk_lookup_column_id: 'child_col1',
          } as LookupType,
        } as ColumnType;

        const relationColumn: ColumnType = {
          id: 'rel_col1',
          uidt: UITypes.LinkToAnotherRecord,
          colOptions: {
            fk_related_model_id: 'related_table_id',
          } as LinkToAnotherRecordType,
        } as ColumnType;

        const meta: TableType = {
          id: 'table1',
          base_id: 'base1',
          columns: [lookupColumn, relationColumn],
        } as TableType;

        const relatedMeta: TableType = {
          id: 'related_table_id',
          base_id: 'base1',
          columns: [childColumn],
        } as TableType;

        const params = {
          serializeSearchQuery: true,
          col: lookupColumn,
          meta,
          metas: {
            'base1:related_table_id': relatedMeta,
          },
        } as any;

        expect(
          helper.serializeValue(['value1', 'value2', 'value3'], params)
        ).toBe('value1, value2, value3');
      });

      it('serializes number values using child Number column', () => {
        const childColumn: ColumnType = {
          id: 'child_col1',
          uidt: UITypes.Number,
        } as ColumnType;

        const lookupColumn: ColumnType = {
          id: 'col1',
          uidt: UITypes.Lookup,
          colOptions: {
            fk_relation_column_id: 'rel_col1',
            fk_lookup_column_id: 'child_col1',
          } as LookupType,
        } as ColumnType;

        const relationColumn: ColumnType = {
          id: 'rel_col1',
          uidt: UITypes.LinkToAnotherRecord,
          colOptions: {
            fk_related_model_id: 'related_table_id',
          } as LinkToAnotherRecordType,
        } as ColumnType;

        const meta: TableType = {
          id: 'table1',
          base_id: 'base1',
          columns: [lookupColumn, relationColumn],
        } as TableType;

        const relatedMeta: TableType = {
          id: 'related_table_id',
          base_id: 'base1',
          columns: [childColumn],
        } as TableType;

        const params = {
          serializeSearchQuery: true,
          col: lookupColumn,
          meta,
          metas: {
            'base1:related_table_id': relatedMeta,
          },
        } as any;

        expect(helper.serializeValue(42, params)).toBe(42);
      });

      it('serializes checkbox values using child Checkbox column', () => {
        const childColumn: ColumnType = {
          id: 'child_col1',
          uidt: UITypes.Checkbox,
        } as ColumnType;

        const lookupColumn: ColumnType = {
          id: 'col1',
          uidt: UITypes.Lookup,
          colOptions: {
            fk_relation_column_id: 'rel_col1',
            fk_lookup_column_id: 'child_col1',
          } as LookupType,
        } as ColumnType;

        const relationColumn: ColumnType = {
          id: 'rel_col1',
          uidt: UITypes.LinkToAnotherRecord,
          colOptions: {
            fk_related_model_id: 'related_table_id',
          } as LinkToAnotherRecordType,
        } as ColumnType;

        const meta: TableType = {
          id: 'table1',
          base_id: 'base1',
          columns: [lookupColumn, relationColumn],
        } as TableType;

        const relatedMeta: TableType = {
          id: 'related_table_id',
          base_id: 'base1',
          columns: [childColumn],
        } as TableType;

        const params = {
          serializeSearchQuery: true,
          col: lookupColumn,
          meta,
          metas: {
            'base1:related_table_id': relatedMeta,
          },
        } as any;

        expect(helper.serializeValue(true, params)).toBe(true);
        // Note: false is treated as falsy and returns null due to !value check
        expect(helper.serializeValue(false, params)).toBeNull();
      });

      it('handles lookup with different base_id (fk_related_base_id)', () => {
        const childColumn: ColumnType = {
          id: 'child_col1',
          uidt: UITypes.SingleLineText,
        } as ColumnType;

        const lookupColumn: ColumnType = {
          id: 'col1',
          uidt: UITypes.Lookup,
          colOptions: {
            fk_relation_column_id: 'rel_col1',
            fk_lookup_column_id: 'child_col1',
          } as LookupType,
        } as ColumnType;

        const relationColumn: ColumnType = {
          id: 'rel_col1',
          uidt: UITypes.LinkToAnotherRecord,
          colOptions: {
            fk_related_model_id: 'related_table_id',
            fk_related_base_id: 'base2', // Different base
          } as LinkToAnotherRecordType,
        } as ColumnType;

        const meta: TableType = {
          id: 'table1',
          base_id: 'base1',
          columns: [lookupColumn, relationColumn],
        } as TableType;

        const relatedMeta: TableType = {
          id: 'related_table_id',
          base_id: 'base2',
          columns: [childColumn],
        } as TableType;

        const params = {
          serializeSearchQuery: true,
          col: lookupColumn,
          meta,
          metas: {
            'base2:related_table_id': relatedMeta, // Uses different base_id
          },
        } as any;

        expect(helper.serializeValue('cross-base value', params)).toBe(
          'cross-base value'
        );
      });

      it('handles array with empty values', () => {
        const childColumn: ColumnType = {
          id: 'child_col1',
          uidt: UITypes.SingleLineText,
        } as ColumnType;

        const lookupColumn: ColumnType = {
          id: 'col1',
          uidt: UITypes.Lookup,
          colOptions: {
            fk_relation_column_id: 'rel_col1',
            fk_lookup_column_id: 'child_col1',
          } as LookupType,
        } as ColumnType;

        const relationColumn: ColumnType = {
          id: 'rel_col1',
          uidt: UITypes.LinkToAnotherRecord,
          colOptions: {
            fk_related_model_id: 'related_table_id',
          } as LinkToAnotherRecordType,
        } as ColumnType;

        const meta: TableType = {
          id: 'table1',
          base_id: 'base1',
          columns: [lookupColumn, relationColumn],
        } as TableType;

        const relatedMeta: TableType = {
          id: 'related_table_id',
          base_id: 'base1',
          columns: [childColumn],
        } as TableType;

        const params = {
          serializeSearchQuery: true,
          col: lookupColumn,
          meta,
          metas: {
            'base1:related_table_id': relatedMeta,
          },
        } as any;

        expect(
          helper.serializeValue(['value1', null, '', 'value2'], params)
        ).toBe('value1, , , value2');
      });
    });
  });

  describe('parseValue', () => {
    it("formats a Lookup of a Link through the Link's display column", () => {
      const link2 = {
        id: 'link2',
        title: 'Event',
        uidt: UITypes.LinkToAnotherRecord,
        colOptions: {
          type: RelationTypes.BELONGS_TO,
          fk_related_model_id: 'events',
          fk_display_value_column_id: 'date',
        } as LinkToAnotherRecordType,
      } as ColumnType;
      const rel1 = {
        id: 'rel1',
        uidt: UITypes.LinkToAnotherRecord,
        colOptions: { fk_related_model_id: 'tasks' } as LinkToAnotherRecordType,
      } as ColumnType;
      const lookup = {
        id: 'lk1',
        uidt: UITypes.Lookup,
        meta: {
          display_type: UITypes.Date,
          display_column_meta: { meta: { date_format: 'DD/MM/YYYY' } },
        },
        colOptions: {
          fk_relation_column_id: 'rel1',
          fk_lookup_column_id: 'link2',
        } as LookupType,
      } as ColumnType;
      const params = {
        col: lookup,
        meta: {
          id: 'projects',
          base_id: 'b',
          columns: [rel1, lookup],
        } as TableType,
        metas: {
          'b:tasks': { id: 'tasks', base_id: 'b', columns: [link2] },
          'b:events': {
            id: 'events',
            base_id: 'b',
            columns: [
              {
                id: 'title',
                title: 'Title',
                uidt: UITypes.SingleLineText,
                pv: true,
              },
              { id: 'date', title: 'EventDate', uidt: UITypes.Date },
            ],
          },
        },
      } as any;

      expect(
        helper.parseValue(
          [
            { Id: 1, Title: 'Ev1', EventDate: '2026-01-15' },
            { Id: 2, Title: 'Ev2', EventDate: '2026-03-02' },
          ],
          params
        )
      ).toBe('15/01/2026, 02/03/2026');
    });

    it('returns null for null value', () => {
      const params = {
        col: {} as ColumnType,
      } as any;

      expect(helper.parseValue(null, params)).toBeNull();
    });

    it('returns null for undefined value', () => {
      const params = {
        col: {} as ColumnType,
      } as any;

      expect(helper.parseValue(undefined, params)).toBeNull();
    });

    it('returns null for empty string', () => {
      const params = {
        col: {} as ColumnType,
      } as any;

      expect(helper.parseValue('', params)).toBeNull();
    });

    it('returns value as-is when child column is not found', () => {
      const lookupColumn: ColumnType = {
        id: 'col1',
        uidt: UITypes.Lookup,
        colOptions: {
          fk_relation_column_id: 'rel_col1',
          fk_lookup_column_id: 'lookup_col1',
        } as LookupType,
      } as ColumnType;

      const relationColumn: ColumnType = {
        id: 'rel_col1',
        uidt: UITypes.LinkToAnotherRecord,
        colOptions: {
          fk_related_model_id: 'related_table_id',
        } as LinkToAnotherRecordType,
      } as ColumnType;

      const meta: TableType = {
        id: 'table1',
        base_id: 'base1',
        columns: [lookupColumn, relationColumn],
      } as TableType;

      const relatedMeta: TableType = {
        id: 'related_table_id',
        base_id: 'base1',
        columns: [], // No child column
      } as TableType;

      const params = {
        col: lookupColumn,
        meta,
        metas: {
          'base1::related_table_id': relatedMeta,
        },
      } as any;

      expect(helper.parseValue('test value', params)).toBe('test value');
    });

    it('parses single value using child column helper', () => {
      const childColumn: ColumnType = {
        id: 'child_col1',
        uidt: UITypes.SingleLineText,
      } as ColumnType;

      const lookupColumn: ColumnType = {
        id: 'col1',
        uidt: UITypes.Lookup,
        colOptions: {
          fk_relation_column_id: 'rel_col1',
          fk_lookup_column_id: 'child_col1',
        } as LookupType,
      } as ColumnType;

      const relationColumn: ColumnType = {
        id: 'rel_col1',
        uidt: UITypes.LinkToAnotherRecord,
        colOptions: {
          fk_related_model_id: 'related_table_id',
        } as LinkToAnotherRecordType,
      } as ColumnType;

      const meta: TableType = {
        id: 'table1',
        base_id: 'base1',
        columns: [lookupColumn, relationColumn],
      } as TableType;

      const relatedMeta: TableType = {
        id: 'related_table_id',
        base_id: 'base1',
        columns: [childColumn],
      } as TableType;

      const params = {
        col: lookupColumn,
        meta,
        metas: {
          'base1::related_table_id': relatedMeta,
        },
      } as any;

      expect(helper.parseValue('test value', params)).toBe('test value');
    });

    it('parses array values using child column helper and joins with comma', () => {
      const childColumn: ColumnType = {
        id: 'child_col1',
        uidt: UITypes.SingleLineText,
      } as ColumnType;

      const lookupColumn: ColumnType = {
        id: 'col1',
        uidt: UITypes.Lookup,
        colOptions: {
          fk_relation_column_id: 'rel_col1',
          fk_lookup_column_id: 'child_col1',
        } as LookupType,
      } as ColumnType;

      const relationColumn: ColumnType = {
        id: 'rel_col1',
        uidt: UITypes.LinkToAnotherRecord,
        colOptions: {
          fk_related_model_id: 'related_table_id',
        } as LinkToAnotherRecordType,
      } as ColumnType;

      const meta: TableType = {
        id: 'table1',
        base_id: 'base1',
        columns: [lookupColumn, relationColumn],
      } as TableType;

      const relatedMeta: TableType = {
        id: 'related_table_id',
        base_id: 'base1',
        columns: [childColumn],
      } as TableType;

      const params = {
        col: lookupColumn,
        meta,
        metas: {
          'base1:related_table_id': relatedMeta,
        },
      } as any;

      expect(helper.parseValue(['value1', 'value2', 'value3'], params)).toBe(
        'value1, value2, value3'
      );
    });
  });

  describe('parseValue with display_type override (Lookup formatting)', () => {
    const buildParams = (childColumn: ColumnType, lookupMeta?: any) => {
      const lookupColumn = {
        id: 'col1',
        uidt: UITypes.Lookup,
        meta: lookupMeta,
        colOptions: {
          fk_relation_column_id: 'rel_col1',
          fk_lookup_column_id: childColumn.id,
        } as LookupType,
      } as ColumnType;

      const relationColumn = {
        id: 'rel_col1',
        uidt: UITypes.LinkToAnotherRecord,
        colOptions: {
          fk_related_model_id: 'related_table_id',
        } as LinkToAnotherRecordType,
      } as ColumnType;

      const meta = {
        id: 'table1',
        base_id: 'base1',
        columns: [lookupColumn, relationColumn],
      } as TableType;

      const relatedMeta = {
        id: 'related_table_id',
        base_id: 'base1',
        columns: [childColumn],
      } as TableType;

      return {
        col: lookupColumn,
        meta,
        metas: { 'base1:related_table_id': relatedMeta },
      } as any;
    };

    it('overrides a number child with the configured Decimal formatting', () => {
      const childColumn = { id: 'c', uidt: UITypes.Number } as ColumnType;
      const params = buildParams(childColumn, {
        display_type: UITypes.Decimal,
        display_column_meta: {
          meta: { precision: 2, separator: SeparatorType.NonePeriod },
          custom: {},
        },
      });

      const expected = ColumnHelper.parseValue(1234.5, {
        ...params,
        col: {
          uidt: UITypes.Decimal,
          meta: { precision: 2, separator: SeparatorType.NonePeriod },
        } as ColumnType,
      });

      expect(helper.parseValue(1234.5, params)).toBe(expected);
    });

    it('inherits the child rendering when no display_type is set', () => {
      const childColumn = { id: 'c', uidt: UITypes.Number } as ColumnType;
      const params = buildParams(childColumn);

      const expected = ColumnHelper.parseValue(1234.5, {
        ...params,
        col: childColumn,
      });

      expect(helper.parseValue(1234.5, params)).toBe(expected);
    });

    it('applies the override to each value of a multi-value lookup', () => {
      const childColumn = { id: 'c', uidt: UITypes.Number } as ColumnType;
      const params = buildParams(childColumn, {
        display_type: UITypes.Decimal,
        display_column_meta: {
          meta: { precision: 1, separator: SeparatorType.NonePeriod },
          custom: {},
        },
      });

      const single = (v: number) =>
        ColumnHelper.parseValue(v, {
          ...params,
          col: {
            uidt: UITypes.Decimal,
            meta: { precision: 1, separator: SeparatorType.NonePeriod },
          } as ColumnType,
        });

      expect(helper.parseValue([1, 2], params)).toBe(
        `${single(1)}, ${single(2)}`
      );
    });

    it('lets the lookup override win over a computed (Formula) child', () => {
      const formulaChild = {
        id: 'c',
        uidt: UITypes.Formula,
        meta: {
          display_type: UITypes.Decimal,
          display_column_meta: { meta: { precision: 0 }, custom: {} },
        },
        colOptions: { parsed_tree: { dataType: 'numeric' } },
      } as unknown as ColumnType;

      const params = buildParams(formulaChild, {
        display_type: UITypes.Decimal,
        display_column_meta: {
          meta: { precision: 3, separator: SeparatorType.NonePeriod },
          custom: {},
        },
      });

      const expected = ColumnHelper.parseValue(1.23456, {
        ...params,
        col: {
          uidt: UITypes.Decimal,
          meta: { precision: 3, separator: SeparatorType.NonePeriod },
        } as ColumnType,
      });

      expect(helper.parseValue(1.23456, params)).toBe(expected);
    });
  });

  describe('parsePlainCellValue', () => {
    it('returns empty string for null value', () => {
      const params = {
        col: {} as ColumnType,
      } as any;

      expect(helper.parsePlainCellValue(null, params)).toBe('');
    });

    it('returns parsed value for valid input', () => {
      const childColumn: ColumnType = {
        id: 'child_col1',
        uidt: UITypes.SingleLineText,
      } as ColumnType;

      const lookupColumn: ColumnType = {
        id: 'col1',
        uidt: UITypes.Lookup,
        colOptions: {
          fk_relation_column_id: 'rel_col1',
          fk_lookup_column_id: 'child_col1',
        } as LookupType,
      } as ColumnType;

      const relationColumn: ColumnType = {
        id: 'rel_col1',
        uidt: UITypes.LinkToAnotherRecord,
        colOptions: {
          fk_related_model_id: 'related_table_id',
        } as LinkToAnotherRecordType,
      } as ColumnType;

      const meta: TableType = {
        id: 'table1',
        base_id: 'base1',
        columns: [lookupColumn, relationColumn],
      } as TableType;

      const relatedMeta: TableType = {
        id: 'related_table_id',
        base_id: 'base1',
        columns: [childColumn],
      } as TableType;

      const params = {
        col: lookupColumn,
        meta,
        metas: {
          'base1::related_table_id': relatedMeta,
        },
      } as any;

      expect(helper.parsePlainCellValue('test value', params)).toBe(
        'test value'
      );
    });
  });
});
