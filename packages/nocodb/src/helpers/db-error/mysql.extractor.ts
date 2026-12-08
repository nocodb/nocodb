import { NcErrorType } from 'nocodb-sdk';
import { DBError, DBErrorKind, tooManyColumnsMessage } from './utils';
import {
  constraintViolationMessage,
  parseConstraintViolation,
} from './constraint';
import type { Logger } from '@nestjs/common';
import type { DBErrorExtractResult, IClientDbErrorExtractor } from './utils';
import { internalDbHostBlockedMessage } from '~/utils/ssrf';

export class MysqlDBErrorExtractor implements IClientDbErrorExtractor {
  constructor(
    private readonly option?: {
      dbErrorLogger?: Logger;
    },
  ) {}

  extract(error: any): DBErrorExtractResult {
    if (!error.code) return;

    let message: string;
    let _extra: Record<string, any>;
    let _type: DBError;
    let _kind: DBErrorKind;
    let httpStatus = 422;

    // mariadb CHECK violations are errno 4025, which mysql2 names after an unrelated mysql error
    const code =
      error.errno === 4025 && parseConstraintViolation(error)?.type === 'check'
        ? 'ER_CHECK_CONSTRAINT_VIOLATED'
        : error.code;

    // todo: handle not null constraint error for all databases
    switch (code) {
      // mysql errors
      case 'ER_TRUNCATED_WRONG_VALUE':
      case 'ER_WRONG_VALUE':
        if (error.message) {
          const typeMismatchMatch = error.message.match(
            /Incorrect (\w+) value: (.+) for column '(\w+)'/i,
          );
          if (typeMismatchMatch) {
            const dataType = typeMismatchMatch[1];
            const invalidValue = typeMismatchMatch[2];
            const columnName = typeMismatchMatch[3];

            message = `Invalid ${dataType} value '${invalidValue}' for column '${columnName}'`;
            _type = DBError.DATA_TYPE_MISMATCH;
            _extra = { dataType, column: columnName, value: invalidValue };
          } else {
            message = 'Invalid data format for a column.';
            _type = DBError.DATA_TYPE_MISMATCH;
          }
        }
        break;
      case 'ER_TABLE_EXISTS_ERROR':
        message = 'The table already exists.';

        if (error.message) {
          const extractTableNameMatch = error.message.match(
            / Table '?(\w+)'? already exists/i,
          );
          if (extractTableNameMatch && extractTableNameMatch[1]) {
            message = `The table '${extractTableNameMatch[1]}' already exists.`;
            _type = DBError.TABLE_EXIST;
            _extra = {
              table: extractTableNameMatch[1],
            };
          }
        }
        break;
      case 'ER_DUP_FIELDNAME':
        message = 'The column already exists.';

        if (error.message) {
          const extractColumnNameMatch = error.message.match(
            / Duplicate column name '(\w+)'/i,
          );
          if (extractColumnNameMatch && extractColumnNameMatch[1]) {
            message = `The column '${extractColumnNameMatch[1]}' already exists.`;
            _type = DBError.COLUMN_EXIST;
            _extra = {
              column: extractColumnNameMatch[1],
            };
          }
        }

        break;
      case 'ER_NO_SUCH_TABLE':
        message = 'The table does not exist.';

        if (error.message) {
          const missingTableMatch = error.message.match(
            / Table '(?:\w+\.)?(\w+)' doesn't exist/i,
          );
          if (missingTableMatch && missingTableMatch[1]) {
            message = `The table '${missingTableMatch[1]}' does not exist`;
            _type = DBError.TABLE_NOT_EXIST;
            _extra = {
              table: missingTableMatch[1],
            };
          }
        }

        break;
      case 'ER_DUP_ENTRY':
        message = 'This record already exists.';
        _type = DBError.UNIQUE_CONSTRAINT_VIOLATION;
        break;
      case 'ER_PARSE_ERROR':
        message =
          "This request couldn't be processed by the database. Please review your input and try again.";
        // our generated SQL is malformed — see the pg 42601 note
        _kind = DBErrorKind.UNKNOWN;
        break;
      case 'ER_NO_DEFAULT_FOR_FIELD':
        message = 'A value is required for this field.';
        break;
      case 'ER_BAD_NULL_ERROR':
        message = 'A null value is not allowed for this field.';
        {
          const extractColNameMatch = error.message.match(
            /Column '(\w+)' cannot be null/i,
          );
          if (extractColNameMatch && extractColNameMatch[1]) {
            message = `The column '${extractColNameMatch[1]}' cannot be null.`;
            _type = DBError.COLUMN_NOT_NULL;
            _extra = {
              column: extractColNameMatch[1],
            };
          }
        }

        break;
      case 'ER_DATA_TOO_LONG': {
        const column = parseConstraintViolation(error)?.column;
        message = column
          ? `The data entered is too long for column '${column}'.`
          : 'The data entered is too long for this field.';
        if (column) _extra = { column };
        break;
      }
      case 'ER_WARN_DATA_OUT_OF_RANGE':
      case 'ER_DATA_OUT_OF_RANGE':
        message = 'Number is out of range for this field.';
        if (error.message) {
          const outOfRangeMatch = error.message.match(
            /Out of range value for column '(\w+)'/i,
          );
          if (outOfRangeMatch && outOfRangeMatch[1]) {
            message = `Number is out of range for column '${outOfRangeMatch[1]}'.`;
            _type = DBError.DATA_TYPE_MISMATCH;
            _extra = {
              column: outOfRangeMatch[1],
            };
          }
        }
        break;
      case 'ER_BAD_FIELD_ERROR':
        {
          message = 'The field you are trying to access does not exist.';
          const extractColNameMatch = error.message.match(
            / Unknown column '(\w+)' in 'field list'/i,
          );
          if (extractColNameMatch && extractColNameMatch[1]) {
            message = `The column '${extractColNameMatch[1]}' does not exist.`;
            _type = DBError.COLUMN_NOT_EXIST;
            _extra = {
              column: extractColNameMatch[1],
            };
          }
        }
        break;
      case 'ER_ACCESS_DENIED_ERROR':
        message = 'You do not have permission to perform this action.';
        httpStatus = 403;
        break;
      case 'ER_LOCK_WAIT_TIMEOUT':
        message = 'A timeout occurred while waiting for a table lock.';
        httpStatus = 500;
        break;
      case 'ER_NO_REFERENCED_ROW':
      case 'ER_NO_REFERENCED_ROW_2':
      case 'ER_CHECK_CONSTRAINT_VIOLATED': {
        const violation = parseConstraintViolation(error);
        message = violation
          ? constraintViolationMessage(violation)
          : code === 'ER_CHECK_CONSTRAINT_VIOLATED'
          ? 'This record does not satisfy a check constraint.'
          : 'The referenced record does not exist.';
        if (violation?.column || violation?.constraint) {
          _extra = {
            ...(violation.column && { column: violation.column }),
            ...(violation.constraint && { constraint: violation.constraint }),
          };
        }
        break;
      }
      case 'ER_ROW_IS_REFERENCED':
      case 'ER_ROW_IS_REFERENCED_2':
        message = 'This record is being referenced by other records.';
        break;
      case 'ER_LOCK_DEADLOCK':
        message = 'Deadlock detected. Please retry the operation.';
        httpStatus = 409;
        break;
      case 'ER_TOO_MANY_FIELDS':
        message = tooManyColumnsMessage();
        break;
      case 'ER_TOO_MANY_ROWS':
        message = 'Query returned too many rows.';
        break;
      case 'ER_JSON_DOCUMENT_TOO_DEEP':
        message =
          'A JSON value is nested more than 100 levels deep, which MySQL cannot read.';
        break;
      case 'ER_INVALID_JSON_PATH':
        message = 'The JSON path is not valid for MySQL.';
        break;
      case 'EACCES':
        message = internalDbHostBlockedMessage();
        httpStatus = 403;
        break;
      default:
        this.option.dbErrorLogger.error(
          `${error.code} is not handled on database mysql`,
        );
        message = `An error occurred when querying mysql database.`;
        httpStatus = 500;
        return;
    }

    return {
      error: NcErrorType.ERR_DATABASE_OP_FAILED,
      message,
      code: error.code,
      httpStatus,
      ...(_extra && { details: _extra }),
      ...(_kind && { kind: _kind }),
    };
  }
}
