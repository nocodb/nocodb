import {
  getColumnResultType,
  getEffectiveLookupColumn,
  getLookupResultType,
  getUITypesForLookupResultType,
  resolveLookupDisplay,
} from './get-lookup-result-type';
import {
  getLinkRecordDisplayValue,
  getLookupChainMissingMeta,
  resolveLookupLinkDisplayColumn,
} from './get-lookup-column-type';
import UITypes from '~/lib/UITypes';
import { RelationTypes } from '~/lib/globals';
import { FormulaDataTypes } from '~/lib/formula/enums';
import {
  ColumnType,
  LinkToAnotherRecordType,
  LookupType,
  TableType,
} from '~/lib/Api';

describe('getUITypesForLookupResultType', () => {
  it('offers number formats for numeric result types', () => {
    for (const t of [
      UITypes.Number,
      UITypes.Decimal,
      UITypes.Currency,
      UITypes.Percent,
      UITypes.Rating,
    ]) {
      expect(getUITypesForLookupResultType(t)).toEqual([
        UITypes.Decimal,
        UITypes.Currency,
        UITypes.Percent,
      ]);
    }
  });

  it('does not offer formatting for Duration (stored as seconds/ms but shown as hh:mm:ss, so reformatting would misrepresent the value)', () => {
    expect(getUITypesForLookupResultType(UITypes.Duration)).toEqual([]);
  });

  it('offers only Date for a Date source (no time to format)', () => {
    expect(getUITypesForLookupResultType(UITypes.Date)).toEqual([UITypes.Date]);
  });

  it('offers only Time for a Time source (no date to format)', () => {
    expect(getUITypesForLookupResultType(UITypes.Time)).toEqual([UITypes.Time]);
  });

  it('offers all date formats for DateTime / Created / LastModified (carry both)', () => {
    for (const t of [
      UITypes.DateTime,
      UITypes.CreatedTime,
      UITypes.LastModifiedTime,
    ]) {
      expect(getUITypesForLookupResultType(t)).toEqual([
        UITypes.Date,
        UITypes.DateTime,
        UITypes.Time,
      ]);
    }
  });

  it('offers nothing for non number/date result types', () => {
    for (const t of [
      UITypes.SingleLineText,
      UITypes.Email,
      UITypes.Checkbox,
      UITypes.Attachment,
      null,
      undefined,
    ]) {
      expect(getUITypesForLookupResultType(t as any)).toEqual([]);
    }
  });
});

describe('getColumnResultType', () => {
  it('returns the uidt directly for a plain column', () => {
    expect(
      getColumnResultType({ uidt: UITypes.Number } as ColumnType)
    ).toBe(UITypes.Number);
    expect(
      getColumnResultType({ uidt: UITypes.Date } as ColumnType)
    ).toBe(UITypes.Date);
  });

  it('unwraps a Formula display_type', () => {
    expect(
      getColumnResultType({
        uidt: UITypes.Formula,
        meta: { display_type: UITypes.Currency },
      } as unknown as ColumnType)
    ).toBe(UITypes.Currency);
  });

  it('maps a Formula parsed_tree dataType when no display_type', () => {
    expect(
      getColumnResultType({
        uidt: UITypes.Formula,
        colOptions: { parsed_tree: { dataType: FormulaDataTypes.NUMERIC } },
      } as unknown as ColumnType)
    ).toBe(UITypes.Decimal);

    expect(
      getColumnResultType({
        uidt: UITypes.Formula,
        colOptions: { parsed_tree: { dataType: FormulaDataTypes.DATE } },
      } as unknown as ColumnType)
    ).toBe(UITypes.Date);

    expect(
      getColumnResultType({
        uidt: UITypes.Formula,
        colOptions: { parsed_tree: { dataType: FormulaDataTypes.STRING } },
      } as unknown as ColumnType)
    ).toBe(UITypes.SingleLineText);
  });

  it('treats a Rollup as numeric', () => {
    expect(
      getColumnResultType({
        uidt: UITypes.Rollup,
        colOptions: { rollup_function: 'sum' },
      } as unknown as ColumnType)
    ).toBe(UITypes.Decimal);
  });

  it('returns null for an unresolved column', () => {
    expect(getColumnResultType(undefined)).toBeNull();
    expect(getColumnResultType({} as ColumnType)).toBeNull();
  });
});

describe('getLookupResultType', () => {
  const buildParams = (child: ColumnType) => {
    const lookupColumn = {
      id: 'lk1',
      uidt: UITypes.Lookup,
      colOptions: {
        fk_relation_column_id: 'rel1',
        fk_lookup_column_id: child.id,
      } as LookupType,
    } as ColumnType;

    const relationColumn = {
      id: 'rel1',
      uidt: UITypes.LinkToAnotherRecord,
      colOptions: {
        fk_related_model_id: 'related',
      } as LinkToAnotherRecordType,
    } as ColumnType;

    const meta = {
      id: 'table1',
      base_id: 'base1',
      columns: [lookupColumn, relationColumn],
    } as TableType;

    const relatedMeta = {
      id: 'related',
      base_id: 'base1',
      columns: [child],
    } as TableType;

    return {
      col: lookupColumn,
      meta,
      metas: { 'base1:related': relatedMeta },
    };
  };

  it('resolves a plain number child', () => {
    expect(
      getLookupResultType(
        buildParams({ id: 'c', uidt: UITypes.Number } as ColumnType)
      )
    ).toBe(UITypes.Number);
  });

  it('resolves a plain text child (not formattable)', () => {
    expect(
      getLookupResultType(
        buildParams({ id: 'c', uidt: UITypes.SingleLineText } as ColumnType)
      )
    ).toBe(UITypes.SingleLineText);
  });

  it('resolves a Formula child via its display_type', () => {
    expect(
      getLookupResultType(
        buildParams({
          id: 'c',
          uidt: UITypes.Formula,
          meta: { display_type: UITypes.Currency },
        } as unknown as ColumnType)
      )
    ).toBe(UITypes.Currency);
  });

  it('resolves a Rollup child as numeric', () => {
    expect(
      getLookupResultType(
        buildParams({
          id: 'c',
          uidt: UITypes.Rollup,
          colOptions: { rollup_function: 'sum' },
        } as unknown as ColumnType)
      )
    ).toBe(UITypes.Decimal);
  });

  it('resolves a nested lookup chain to the leaf type', () => {
    // outer lookup -> inner lookup (on related table) -> Date column (on leaf table)
    const dateCol = { id: 'dc', uidt: UITypes.Date } as ColumnType;

    const innerLookup = {
      id: 'inner',
      uidt: UITypes.Lookup,
      colOptions: {
        fk_relation_column_id: 'rel2',
        fk_lookup_column_id: 'dc',
      } as LookupType,
    } as ColumnType;

    const rel2 = {
      id: 'rel2',
      uidt: UITypes.LinkToAnotherRecord,
      colOptions: { fk_related_model_id: 'leaf' } as LinkToAnotherRecordType,
    } as ColumnType;

    const outerLookup = {
      id: 'outer',
      uidt: UITypes.Lookup,
      colOptions: {
        fk_relation_column_id: 'rel1',
        fk_lookup_column_id: 'inner',
      } as LookupType,
    } as ColumnType;

    const rel1 = {
      id: 'rel1',
      uidt: UITypes.LinkToAnotherRecord,
      colOptions: { fk_related_model_id: 'related' } as LinkToAnotherRecordType,
    } as ColumnType;

    const meta = {
      id: 'table1',
      base_id: 'base1',
      columns: [outerLookup, rel1],
    } as TableType;

    const relatedMeta = {
      id: 'related',
      base_id: 'base1',
      columns: [innerLookup, rel2],
    } as TableType;

    const leafMeta = {
      id: 'leaf',
      base_id: 'base1',
      columns: [dateCol],
    } as TableType;

    expect(
      getLookupResultType({
        col: outerLookup,
        meta,
        metas: {
          'base1:related': relatedMeta,
          'base1:leaf': leafMeta,
        },
      })
    ).toBe(UITypes.Date);
  });
});

describe('getEffectiveLookupColumn (stale-override guard)', () => {
  const lookupMeta = (displayType: UITypes) => ({
    display_type: displayType,
    display_column_meta: { meta: { precision: 2 }, custom: {} },
  });

  it('returns the child unchanged when no display_type is set', () => {
    const child = { id: 'c', uidt: UITypes.Number } as ColumnType;
    expect(getEffectiveLookupColumn({}, child)).toBe(child);
    expect(getEffectiveLookupColumn(null, child)).toBe(child);
  });

  it('applies the override when still valid for the child result type', () => {
    const child = { id: 'c', uidt: UITypes.Number } as ColumnType;
    const eff = getEffectiveLookupColumn(lookupMeta(UITypes.Currency), child);
    expect(eff).not.toBe(child);
    expect(eff.uidt).toBe(UITypes.Currency);
  });

  it('IGNORES a stale override when the child type no longer supports it', () => {
    // saved Currency override, but the looked-up field is now text
    const child = { id: 'c', uidt: UITypes.SingleLineText } as ColumnType;
    expect(getEffectiveLookupColumn(lookupMeta(UITypes.Currency), child)).toBe(child);
  });

  it('ignores a stale date override on a now-number child', () => {
    const child = { id: 'c', uidt: UITypes.Number } as ColumnType;
    expect(getEffectiveLookupColumn(lookupMeta(UITypes.Date), child)).toBe(child);
  });

  it('applies a Date override to a Date child but not a DateTime-only override', () => {
    const child = { id: 'c', uidt: UITypes.Date } as ColumnType;
    expect(getEffectiveLookupColumn(lookupMeta(UITypes.Date), child).uidt).toBe(UITypes.Date);
    // Date child can't be formatted as Time (no time component)
    expect(getEffectiveLookupColumn(lookupMeta(UITypes.Time), child)).toBe(child);
  });

  it('is permissive for computed children (Formula/Rollup/Lookup) — leaf not resolvable here', () => {
    for (const uidt of [UITypes.Formula, UITypes.Rollup, UITypes.Lookup]) {
      const child = { id: 'c', uidt } as ColumnType;
      const eff = getEffectiveLookupColumn(lookupMeta(UITypes.Currency), child);
      expect(eff.uidt).toBe(UITypes.Currency);
    }
  });
});

describe('Lookup chain ending at a Link', () => {
  // table1 --rel1--> table2 (has link2) --link2--> table3 (Title pv, EventDate)
  const titleCol = {
    id: 'title',
    title: 'Title',
    uidt: UITypes.SingleLineText,
    pv: true,
  } as ColumnType;
  const dateCol = {
    id: 'date',
    title: 'EventDate',
    uidt: UITypes.Date,
  } as ColumnType;

  const build = ({
    displayValueColumnId,
    pvIsDate = false,
    nested = false,
    linkType = RelationTypes.BELONGS_TO,
  }: {
    displayValueColumnId?: string;
    pvIsDate?: boolean;
    nested?: boolean;
    linkType?: RelationTypes;
  } = {}) => {
    const link2 = {
      id: 'link2',
      uidt: UITypes.LinkToAnotherRecord,
      colOptions: {
        type: linkType,
        fk_related_model_id: 'table3',
        fk_display_value_column_id: displayValueColumnId,
      } as LinkToAnotherRecordType,
    } as ColumnType;
    const table3 = {
      id: 'table3',
      base_id: 'base1',
      columns: pvIsDate
        ? [
            { ...titleCol, pv: false },
            { ...dateCol, pv: true },
          ]
        : [titleCol, dateCol],
    } as TableType;
    const rel1 = {
      id: 'rel1',
      uidt: UITypes.LinkToAnotherRecord,
      colOptions: { fk_related_model_id: 'table2' } as LinkToAnotherRecordType,
    } as ColumnType;
    const lookupOfLink = {
      id: 'lk1',
      uidt: UITypes.Lookup,
      colOptions: {
        fk_relation_column_id: 'rel1',
        fk_lookup_column_id: 'link2',
      } as LookupType,
    } as ColumnType;
    const table2 = {
      id: 'table2',
      base_id: 'base1',
      columns: [link2, rel1],
    } as TableType;
    const metas = { 'base1:table2': table2, 'base1:table3': table3 };

    if (!nested) {
      return {
        col: lookupOfLink,
        meta: { id: 'table1', base_id: 'base1', columns: [rel1, lookupOfLink] },
        metas,
      };
    }

    // table0 --rel0--> table1, looking up table1's Lookup of the Link
    const table1 = {
      id: 'table1',
      base_id: 'base1',
      columns: [rel1, lookupOfLink],
    } as TableType;
    const rel0 = {
      id: 'rel0',
      uidt: UITypes.LinkToAnotherRecord,
      colOptions: { fk_related_model_id: 'table1' } as LinkToAnotherRecordType,
    } as ColumnType;
    const outer = {
      id: 'lk0',
      uidt: UITypes.Lookup,
      colOptions: {
        fk_relation_column_id: 'rel0',
        fk_lookup_column_id: 'lk1',
      } as LookupType,
    } as ColumnType;
    return {
      col: outer,
      meta: { id: 'table0', base_id: 'base1', columns: [rel0, outer] },
      metas: { ...metas, 'base1:table1': table1 },
    };
  };

  it("resolves to the Link's custom display value column", () => {
    const params = build({ displayValueColumnId: 'date' });
    expect(getLookupResultType(params)).toBe(UITypes.Date);
    expect(resolveLookupLinkDisplayColumn(params)?.id).toBe('date');
  });

  it("resolves to the related table's display value", () => {
    expect(getLookupResultType(build({ pvIsDate: true }))).toBe(UITypes.Date);
    expect(getLookupResultType(build())).toBe(UITypes.SingleLineText);
  });

  it('resolves through nested Lookups', () => {
    expect(
      getLookupResultType(build({ displayValueColumnId: 'date', nested: true }))
    ).toBe(UITypes.Date);
  });

  it('formats the display column, checked against its type', () => {
    const displayColumn = resolveLookupLinkDisplayColumn(
      build({ displayValueColumnId: 'date' })
    )!;
    const link = {
      id: 'link2',
      uidt: UITypes.LinkToAnotherRecord,
    } as ColumnType;

    const eff = getEffectiveLookupColumn(
      {
        display_type: UITypes.Date,
        display_column_meta: { meta: { date_format: 'DD/MM/YYYY' } },
      },
      link,
      displayColumn
    );
    expect(eff).toMatchObject({
      title: 'EventDate',
      uidt: UITypes.Date,
      meta: { date_format: 'DD/MM/YYYY' },
    });

    // a Date can't be formatted as Currency
    expect(
      getEffectiveLookupColumn(
        { display_type: UITypes.Currency },
        link,
        displayColumn
      )
    ).toBe(link);
  });

  it('falls back to the display value when the custom column is unsupported', () => {
    const params = build({ displayValueColumnId: 'date', pvIsDate: false });
    const table3 = params.metas['base1:table3'];
    table3.columns = [
      titleCol,
      { ...dateCol, uidt: UITypes.Attachment } as ColumnType,
    ];
    expect(resolveLookupLinkDisplayColumn(params)?.id).toBe('title');
  });

  it("skips the format until the Link's related table is loaded", () => {
    const params = build({ displayValueColumnId: 'date', nested: true });
    const innerLookup = params.metas['base1:table1'].columns[1];
    const config = { display_type: UITypes.Date };

    expect(
      resolveLookupDisplay(config, innerLookup, params).linkDisplayColumn?.id
    ).toBe('date');

    const { 'base1:table3': _table3, ...withoutLinkTable } = params.metas;
    const unresolved = resolveLookupDisplay(config, innerLookup, {
      ...params,
      metas: withoutLinkTable,
    });
    expect(unresolved.column).toBe(innerLookup);
    expect(unresolved.linkDisplayColumn).toBeUndefined();
  });

  it('skips the format while a middle table of the chain is not loaded', () => {
    const params = build({ displayValueColumnId: 'date', nested: true });
    const innerLookup = params.metas['base1:table1'].columns[1];
    const { 'base1:table2': _table2, ...withoutMiddle } = params.metas;

    expect(
      resolveLookupDisplay({ display_type: UITypes.Date }, innerLookup, {
        ...params,
        metas: withoutMiddle,
      }).column
    ).toBe(innerLookup);
  });

  it('keeps a has-many Link unformatted: its lookup holds no records', () => {
    const params = build({
      displayValueColumnId: 'date',
      linkType: RelationTypes.HAS_MANY,
    });
    expect(getLookupResultType(params)).toBe(UITypes.LinkToAnotherRecord);
    expect(resolveLookupLinkDisplayColumn(params)).toBeUndefined();
  });

  it('formats a one-to-one Link from either side', () => {
    const params = build({
      displayValueColumnId: 'date',
      linkType: RelationTypes.ONE_TO_ONE,
    });
    expect(getLookupResultType(params)).toBe(UITypes.Date);
  });

  it('names the first table of the chain that is not loaded', () => {
    const params = build({ displayValueColumnId: 'date', nested: true });
    expect(getLookupChainMissingMeta(params)).toBeUndefined();

    const { 'base1:table2': _t2, ...withoutMiddle } = params.metas;
    expect(
      getLookupChainMissingMeta({ ...params, metas: withoutMiddle })
    ).toEqual({ baseId: 'base1', modelId: 'table2' });

    const { 'base1:table3': _t3, ...withoutLinkTable } = params.metas;
    expect(
      getLookupChainMissingMeta({ ...params, metas: withoutLinkTable })
    ).toEqual({ baseId: 'base1', modelId: 'table3' });

    const hasMany = build({ linkType: RelationTypes.HAS_MANY });
    const { 'base1:table3': _t3hm, ...hmWithoutLinkTable } = hasMany.metas;
    expect(
      getLookupChainMissingMeta({ ...hasMany, metas: hmWithoutLinkTable })
    ).toBeUndefined();
  });

  it('reads the display value out of a linked record', () => {
    expect(
      getLinkRecordDisplayValue(
        { Id: 1, Title: 'Ev1', EventDate: '2026-01-15' },
        dateCol
      )
    ).toBe('2026-01-15');
    expect(getLinkRecordDisplayValue({ date: '2026-01-15' }, dateCol)).toBe(
      '2026-01-15'
    );
    expect(getLinkRecordDisplayValue('2026-01-15', dateCol)).toBe('2026-01-15');
  });
});
