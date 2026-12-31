import {
  ChartTypes,
  TextWidgetTypes,
  WidgetDataSourceTypes,
  WidgetType,
  WidgetTypes,
} from '.';
import { DEFAULT_FUNNEL_POPULATION, defaultFunnelStageColumn } from './charts';
import { ColumnType } from '~/lib/Api';
import UITypes from '~/lib/UITypes';
import { isSystemColumn } from '~/lib/helperFunctions';
import { AllAggregations } from '~/lib/aggregationHelper';
import {
  isBarcode,
  isLookup,
  isQrCode,
} from '~/lib/columnHelper/utils/virtualCell';
import { isButton } from '~/lib/columnHelper/utils/cell';

/** Initial grid dimensions for a new widget of this type. */
export function getDefaultWidgetDimensions(widgetType: WidgetTypes): {
  x: number;
  y: number;
  w: number;
  h: number;
} {
  // A switch, not a module-scope map: `WidgetTypes` comes from a circular
  // import and is undefined while this module evaluates.
  switch (widgetType) {
    case WidgetTypes.METRIC:
      return { x: 0, y: 0, w: 1, h: 2 };
    case WidgetTypes.IFRAME:
      return { x: 0, y: 0, w: 2, h: 4 };
    case WidgetTypes.TEXT:
      return { x: 0, y: 0, w: 2, h: 1 };
    case WidgetTypes.GAUGE:
      return { x: 0, y: 0, w: 2, h: 3 };
    default:
      return { x: 0, y: 0, w: 2, h: 5 };
  }
}

export const calculateNextPosition = (
  existingWidgets: WidgetType[],
  newWidgetDimensions: { w: number; h: number },
  gridColumns: number = 4
) => {
  if (existingWidgets.length === 0) {
    return { x: 0, y: 0 };
  }

  const { w: newW, h: newH } = newWidgetDimensions;

  // Early return if widget is too wide
  if (newW > gridColumns) {
    return { x: 0, y: 0 };
  }

  // Create a 2D grid to track occupied cells more efficiently
  const grid = new Map<number, Set<number>>();
  let maxY = 0;

  // Build the occupation map
  for (const widget of existingWidgets) {
    // widgets created over the API before positions were defaulted have none
    if (!widget.position) continue;
    const { x, y, w, h } = widget.position;
    const endY = y + h;
    maxY = Math.max(maxY, endY);

    for (let row = y; row < endY; row++) {
      if (!grid.has(row)) {
        grid.set(row, new Set());
      }
      const rowSet = grid.get(row)!;
      for (let col = x; col < x + w; col++) {
        rowSet.add(col);
      }
    }
  }

  // position checking
  const isPositionAvailable = (x: number, y: number): boolean => {
    for (let row = y; row < y + newH; row++) {
      const rowSet = grid.get(row);
      if (rowSet) {
        for (let col = x; col < x + newW; col++) {
          if (rowSet.has(col)) return false;
        }
      }
    }
    return true;
  };

  // Find the first available position, scanning row by row
  const maxX = gridColumns - newW;
  for (let y = 0; y <= maxY + 1; y++) {
    for (let x = 0; x <= maxX; x++) {
      if (isPositionAvailable(x, y)) {
        return { x, y };
      }
    }
  }

  // Fallback: place at bottom-left
  return { x: 0, y: maxY };
};

const defaultGaugeWidgetRange = [
  { color: '#FF6E76', min: 0, max: 33, label: 'Low' },
  { color: '#FDDD60', min: 33, max: 67, label: 'Medium' },
  { color: '#7CFFB2', min: 67, max: 100, label: 'High' },
];

const getDefaultConfig = (
  widgetType: WidgetTypes,
  chartType?: ChartTypes,
  columns?: Array<ColumnType>
) => {
  switch (widgetType) {
    case WidgetTypes.METRIC:
      return {
        dataSource: WidgetDataSourceTypes.MODEL,
        metric: {
          type: 'count' as const,
          aggregation: 'count' as const,
        },
        appearance: {
          type: 'filled' as const,
          theme: 'purple' as const,
        },
      };

    case WidgetTypes.GAUGE:
      return {
        dataSource: WidgetDataSourceTypes.MODEL,
        metric: {
          type: 'count' as const,
          aggregation: 'count' as const,
        },
        appearance: {
          showValue: true,
          ranges: defaultGaugeWidgetRange,
        },
      };

    case WidgetTypes.CHART:
      return getDefaultChartConfig(chartType, columns);
    case WidgetTypes.IFRAME:
      return {
        url: 'https://nocodb.com',
        allowFullScreen: false,
      };
    case WidgetTypes.TEXT:
      return {
        content: 'Enter text here',
        type: TextWidgetTypes.Markdown,
        formatting: {
          horizontalAlign: 'flex-start',
          verticalAlign: 'flex-start',
          bold: false,
          italic: false,
          underline: false,
          strikethrough: false,
        },
        appearance: {
          font: {
            family: 'Arial',
            weight: 400,
            size: 16,
            lineHeight: 1,
          },
          color: '#000000',
        },
      };

    default:
      return {};
  }
};

const getDefaultChartConfig = (
  chartType?: ChartTypes,
  columns?: Array<ColumnType>
) => {
  const baseConfig = {
    dataSource: WidgetDataSourceTypes.MODEL,
  };

  // Helper function to get the best column for category field
  const getDefaultCategoryColumn = (columns?: Array<ColumnType>): string => {
    if (!columns || columns?.length === 0) return '';

    // Priority 1: SingleSelect
    const singleSelectColumn = columns.find(
      (col) => col.uidt === UITypes.SingleSelect
    );
    if (singleSelectColumn) return singleSelectColumn.id;

    // Priority 2: SingleLineText
    const singleLineTextColumn = columns.find(
      (col) => col.uidt === UITypes.SingleLineText
    );
    if (singleLineTextColumn) return singleLineTextColumn.id;

    // Fallback: first column
    return columns[0]?.id || '';
  };

  const getDefaultYAxisColumn = (columns?: Array<ColumnType>): string => {
    if (!columns || columns?.length === 0) return '';

    // Priority 1: SingleSelect
    const singleSelectColumn = columns.find(
      (col) => col.uidt === UITypes.SingleSelect
    );
    if (singleSelectColumn) return singleSelectColumn.id;

    // Priority 2: SingleLineText
    const singleLineTextColumn = columns.find(
      (col) => col.uidt === UITypes.SingleLineText
    );
    if (singleLineTextColumn) return singleLineTextColumn.id;

    // Fallback: first column
    return (
      columns.find(
        (col) =>
          !isSystemColumn(col) &&
          !isButton(col) &&
          !isLookup(col) &&
          !isQrCode(col) &&
          !isBarcode(col)
      )?.id || null
    );
  };

  switch (chartType) {
    case ChartTypes.PIE:
      return {
        ...baseConfig,
        chartType: ChartTypes.PIE,
        data: {
          category: {
            column_id: getDefaultCategoryColumn(columns),
            orderBy: 'default' as const,
            includeEmptyRecords: false,
            includeOthers: true,
            categoryLimit: 10,
          },
          value: {
            type: 'count' as const,
          },
        },
        appearance: {
          size: 'medium' as const,
          showCountInLegend: true,
          showPercentageOnChart: true,
          legendPosition: 'right' as const,
          colorSchema: 'default' as const,
          customColorSchema: [],
        },
        permissions: {
          allowUserToPrint: true,
          allowUsersToViewRecords: false,
        },
      };

    case ChartTypes.DONUT:
      return {
        ...baseConfig,
        chartType: ChartTypes.DONUT,
        data: {
          category: {
            column_id: getDefaultCategoryColumn(columns),
            orderBy: 'default' as const,
            includeEmptyRecords: false,
            includeOthers: true,
            categoryLimit: 10,
          },
          value: {
            type: 'count' as const,
          },
        },
        appearance: {
          size: 'medium' as const,
          showCountInLegend: true,
          showPercentageOnChart: true,
          legendPosition: 'right' as const,
          colorSchema: 'default' as const,
          customColorSchema: [],
        },
        permissions: {
          allowUserToPrint: true,
          allowUsersToViewRecords: false,
        },
      };

    case ChartTypes.BAR:
    case ChartTypes.LINE:
      return {
        ...baseConfig,
        chartType: chartType,
        appearance: {
          showCountInLegend: true,
          legendPosition: 'top',
          showPercentageOnChart: true,
        },
        data: {
          xAxis: {
            column_id: getDefaultCategoryColumn(columns),
            sortBy: 'xAxis' as const,
            orderBy: 'default' as const,
            includeEmptyRecords: false,
            includeOthers: false,
            categoryLimit: 10,
          },
          yAxis: {
            startAtZero: true,
            fields: [
              {
                column_id: getDefaultYAxisColumn(columns),
                // Y usually lands on the X column; a unique count of it is 1 per bar.
                aggregation: AllAggregations.Count,
              },
            ],
            groupBy: null,
          },
        },
        permissions: {
          allowUserToPrint: false,
          allowUsersToViewRecords: false,
        },
      };

    case ChartTypes.TREEMAP:
      return {
        ...baseConfig,
        chartType: ChartTypes.TREEMAP,
        data: {
          category: {
            column_id: getDefaultCategoryColumn(columns),
            orderBy: 'default' as const,
            includeEmptyRecords: false,
            includeOthers: false,
            categoryLimit: 12,
          },
          value: {
            type: 'count' as const,
          },
        },
        appearance: {
          size: 'medium' as const,
          showValueInChart: true,
          colorSchema: 'default' as const,
        },
        permissions: {
          allowUserToPrint: true,
          allowUsersToViewRecords: false,
        },
      };

    case ChartTypes.FUNNEL:
      return {
        ...baseConfig,
        chartType: ChartTypes.FUNNEL,
        data: {
          category: {
            column_id: defaultFunnelStageColumn(columns)?.id ?? '',
            excludedStages: [],
          },
          value: {
            type: 'count' as const,
          },
          population: DEFAULT_FUNNEL_POPULATION,
        },
        appearance: {
          size: 'medium' as const,
          showValueInChart: true,
          showConversionInChart: true,
          colorSchema: 'default' as const,
        },
        permissions: {
          allowUserToPrint: true,
          allowUsersToViewRecords: false,
        },
      };

    default:
      return {
        ...baseConfig,
        chartType,
      };
  }
};

export { getDefaultConfig, defaultGaugeWidgetRange };
