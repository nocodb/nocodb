export const whereDescription = `Filter records using NocoDB query syntax.

SYNTAX:
  Basic:           (field,operator,value)
  No-value ops:    (field,operator)
  Date with sub:   (field,operator,sub_operator) or (field,operator,sub_operator,value)
  Multiple values: (field,operator,value1,value2,value3)

OPERATORS:

  Text/General:
    eq        Equal to                    (name,eq,John)
    neq       Not equal to                (status,neq,archived)
    like      Contains                    (name,like,john) or (name,like,%john%)
    nlike     Does not contain            (name,nlike,test)
    in        In list of values           (status,in,active,pending,review)
    (like/nlike: one outer %…% is optional; any other % or _ matches literally)

  Numeric:
    gt        Greater than (>)            (price,gt,100)
    lt        Less than (<)               (stock,lt,10)
    gte       Greater than or equal (>=)  (rating,gte,4)
    lte       Less than or equal (<=)     (age,lte,65)

  Range: btw/nbtw take two bounds on Number, Decimal, Currency, Percent, Rating,
  Duration, Time and text fields. They are REJECTED on Date/DateTime and Checkbox;
  use two bounds there.
    Between (inclusive)        (price,btw,10,100)
    Not between                (score,nbtw,0,50)

  Null/Empty (no value needed):
    blank     Is blank (null or empty)    (notes,blank)
    notblank  Is not blank                (email,notblank)
    null      Is null                     (deleted_at,null)
    notnull   Is not null                 (created_by,notnull)
    empty     Is empty string             (description,empty)
    notempty  Is not empty string         (title,notempty)

  Boolean/Checkbox (no value needed):
    checked      Is checked/true          (is_active,checked)
    notchecked   Is not checked/false     (is_archived,notchecked)

  Multi-Select/Tags:
    allof     Contains all of             (tags,allof,urgent,important)
    anyof     Contains any of             (tags,anyof,bug,feature)
    nallof    Does not contain all of     (tags,nallof,spam,junk)
    nanyof    Does not contain any of     (categories,nanyof,draft,deleted)

DATE/TIME FILTERING (for Date, DateTime, CreatedTime, LastModifiedTime fields):

  Date fields require a sub-operator. Syntax: (field,operator,sub_operator) or (field,operator,sub_operator,value)

  CRITICAL: To filter by a specific calendar date you MUST use the "exactDate" sub-operator and put the
  date in the value slot — NEVER place a YYYY-MM-DD date directly after the operator.
    CORRECT:   (due_date,eq,exactDate,2026-06-01)    WRONG: (due_date,eq,2026-06-01)
    CORRECT:   (due_date,gt,exactDate,2026-06-01)    WRONG: (due_date,gt,2026-06-01)
  A bare date with no sub-operator is read as the sub-operator and rejected ("'2026-06-01' is not supported").

  isWithin - Check if date falls within a time range:
    Sub-operators (no value): pastWeek, pastMonth, pastYear, nextWeek, nextMonth, nextYear
    Sub-operators (value = days): pastNumberOfDays, nextNumberOfDays
    Calendar periods (no value, weeks start Monday): thisCalendarWeek, thisCalendarMonth, thisCalendarYear,
      lastCalendarWeek, lastCalendarMonth, lastCalendarYear, nextCalendarWeek, nextCalendarMonth, nextCalendarYear
    Date range (value = from,to; both days included): dateRange
    Examples:
      (created_at,isWithin,pastWeek)           Last 7 days
      (created_at,isWithin,pastMonth)          Last 30 days
      (due_date,isWithin,pastNumberOfDays,14)  Last 14 days
      (due_date,isWithin,nextNumberOfDays,30)  Next 30 days
      (due_date,isWithin,thisCalendarMonth)    1st to last day of the current month
      (due_date,isWithin,dateRange,2026-06-01,2026-06-30)  June 2026

  eq, neq, gt, lt, gte, lte - Date comparisons (gt=after, lt=before, gte=on or after, lte=on or before):
    Sub-operators (no value): today, tomorrow, yesterday, oneWeekAgo, oneWeekFromNow, oneMonthAgo, oneMonthFromNow
    Sub-operators (value = days): daysAgo, daysFromNow
    Sub-operators (value = hours/minutes, DateTime only): hoursAgo, hoursFromNow, minutesAgo, minutesFromNow
    Sub-operator (value = YYYY-MM-DD): exactDate
    Examples:
      (created_at,eq,today)                    Created today
      (due_date,lt,today)                      Overdue (before today)
      (updated_at,gt,oneWeekAgo)               Updated after one week ago
      (event_date,eq,exactDate,2024-06-15)     On exact date
      (deadline,lt,exactDate,2024-12-31)       Before Dec 31, 2024
      (created_at,gte,daysAgo,7)               Created within last 7 days

  Date ranges - btw/nbtw are NOT supported on date fields. Use two bounds:
      (event_date,gte,exactDate,2024-01-01)~and(event_date,lte,exactDate,2024-12-31)

  in - Match any of several exact dates (sub-operator required):
      (due_date,in,exactDate,2024-06-15,2024-07-01)

  Null checks for dates (no sub-operator):
      (due_date,blank)                         Date is not set
      (due_date,notblank)                      Date is set

LOGICAL OPERATIONS:

  IMPORTANT: Use ~and, ~or, ~not (with tilde). Plain "and"/"or" will error, and so
  does "~AND"/"~OR" — the operators are lowercase.

  AND: (filter1)~and(filter2)           Example: (name,eq,John)~and(age,gte,18)
  OR:  (filter1)~or(filter2)            Example: (status,eq,active)~or(status,eq,pending)
  NOT: ~not(filter)                     Example: ~not(is_deleted,checked)

  CRITICAL — never put whitespace after ~and/~or/~not. A space or newline before
  them is fine; one after them is a parse error. Write the whole clause on one line.
    CORRECT:   (a,eq,1)~and(b,eq,2)     WRONG: (a,eq,1)~and (b,eq,2)

  ~not only starts an expression or a group. To negate a later term, wrap it:
    CORRECT:   (a,eq,1)~and(~not(b,checked))     WRONG: (a,eq,1)~and~not(b,checked)

  Nested grouping works:  ((status,eq,active)~or(status,eq,pending))~and(country,eq,USA)
  For a single field, 'in' is shorter:  (status,in,active,pending)~and(country,eq,USA)

SPECIAL VALUES:
  NULL value:         (field,eq,null) — in a where string only; in a structured
                      filter use operator blank or null (value 'null' is the text)
  Empty string:       (field,eq,'') or (field,eq,"")
  Value with comma:   (field,eq,"hello, world")
  Value with quotes:  (field,eq,"it's here") or (field,eq,'say "hello"')
  Field with spaces:  (Full Name,eq,John)    Quotes optional: ("Full Name",eq,John)
  NOTE: a field name must not carry a trailing space — (name ,eq,John) reports
  "field 'name ' not found". A trailing space in a VALUE is kept, so (name,eq,John )
  filters on "John " and silently matches nothing.

EXAMPLES:
  Active users this month:     (status,eq,active)~and(created_at,isWithin,pastMonth)
  Overdue high-priority:       (due_date,lt,today)~and(priority,eq,high)~and(completed,notchecked)
  Orders $100-$500 pending:    (amount,gte,100)~and(amount,lte,500)~and(status,in,pending,processing)
  Updated recently, not archived: (updated_at,isWithin,pastNumberOfDays,14)~and(is_archived,notchecked)
  Multiple segments & countries: (Segment,in,Government,Enterprise)~and(Country,in,Germany,France)
`;

// Same syntax as `whereDescription`, without the 5.5KB operator manual. That
// manual is carried once, by queryRecords.where; every other filter param
// points here. A per-tool grant can omit queryRecords; the pointer's example
// is then all the caller gets.
export const whereDescriptionRef = `Filter records using NocoDB query syntax, e.g. (status,eq,active)~and(amount,gte,100).

For the complete operator list, date sub-operators, quoting rules and examples, see the \`where\` parameter of the \`queryRecords\` tool — the syntax is identical.`;

export const aggregationDescription = `Aggregation type:
       • Numerical: sum, min, max, avg, median, std_dev, range (for numbers)
       • Common: count, count_empty, count_filled, count_unique, percent_empty, percent_filled, percent_unique (for all types)
       • Boolean: checked, unchecked, percent_checked, percent_unchecked (for checkboxes)
       • Date: earliest_date, latest_date, date_range, month_range (for dates)`;
