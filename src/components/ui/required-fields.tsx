import * as React from 'react';

/* Which fields carry the asterisk, taken from the form's own validation rather
 * than marked by hand on each input.
 *
 * WHY THIS EXISTS
 *
 * The shared Label has taken a `required` prop for a while, but almost nothing
 * passed it, so mandatory fields across the app showed no mark at all. Marking
 * ~700 inputs by hand would mean reading every validation schema and copying
 * its answer into the JSX beside it - and copies drift: a field made optional
 * in the schema keeps its asterisk until somebody notices.
 *
 * A form wraps its fields once, and every Input and Select inside it reads the
 * schema by field name. There is one source of truth, and it is the one the
 * submit button already obeys.
 */

const RequiredFieldsContext = React.createContext<Set<string> | null>(null);

/** The field names a yup schema will refuse to submit empty.
 *
 *  `context` is the same object the form hands its resolver. Schemas that make
 *  a field required only in certain states - `.when('$currentStep', ...)` on a
 *  wizard, say - describe as optional without it, so a form that has a context
 *  passes it and gets the answer for the state it is actually in. */
export const requiredFieldsOf = (
  schema: unknown,
  context?: Record<string, unknown>,
): Set<string> => {
  const names = new Set<string>();
  try {
    /* `describe` is a yup Schema *method*, not a plain function: internally it
       reads `this.fields`/`this.tests` off the schema, starting with
       `this.clone()`. Pulling it off the object first and calling it detached
       (`const describe = schema.describe; describe()`) drops that `this` and
       throws "Cannot read properties of undefined (reading 'clone')" - caught
       right below, silently, so every field came back not-required. Call it
       as a method on `schema` so `this` stays bound. */
    const typedSchema = schema as {
      describe?: (options?: { context?: Record<string, unknown> }) => {
        fields?: Record<string, unknown>;
      };
    };
    const described = context
      ? typedSchema?.describe?.({ context })
      : typedSchema?.describe?.();
    for (const [name, field] of Object.entries(described?.fields ?? {})) {
      /* `optional: false` is yup's own answer for `.required()`, and it covers
         every field type. */
      if ((field as { optional?: boolean })?.optional === false) names.add(name);
    }
  } catch {
    /* A schema shape this cannot describe simply marks nothing. An asterisk is
       not worth throwing a form away over. */
  }
  return names;
};

export const RequiredFieldsProvider = ({
  schema,
  context,
  children,
}: {
  schema: unknown;
  context?: Record<string, unknown>;
  children: React.ReactNode;
}) => {
  /* The context object is usually rebuilt each render, so key the memo on its
     contents rather than its identity - otherwise this recomputes constantly. */
  const contextKey = context ? JSON.stringify(context) : '';
  const required = React.useMemo(() => requiredFieldsOf(schema, context), [schema, contextKey]);
  return (
    <RequiredFieldsContext.Provider value={required}>{children}</RequiredFieldsContext.Provider>
  );
};

/** Whether the enclosing form's schema requires this field. False outside a
 *  provider, so a field is never marked required on a guess. */
export const useIsRequiredField = (name?: string) => {
  const required = React.useContext(RequiredFieldsContext);
  return Boolean(name && required?.has(name));
};
