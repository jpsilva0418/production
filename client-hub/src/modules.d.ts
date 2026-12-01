// Wrangler bundles .sql files as text modules (its default "Text" rule).
declare module '*.sql' {
  const sql: string;
  export default sql;
}

// The agreement template is bundled as binary data (a "Data" module rule in Wrangler).
declare module '*.pdf' {
  const data: ArrayBuffer;
  export default data;
}
