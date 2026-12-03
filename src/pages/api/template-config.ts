import type { APIRoute } from 'astro';
import { getConnectionPool } from '../../compared/infrastructure/database/sqlServerConnection'; 
import { resolveConnectionEnv } from '../../compared/domain/config/environments'; 

export const GET: APIRoute = async ({ url }) => {
  const templateIdRaw = url.searchParams.get('templateId');
  const envId = url.searchParams.get('env') ?? 'MDEPYD01NEW'; 

  if (!templateIdRaw) {
    return new Response(
      JSON.stringify({ error: 'templateId requerido' }),
      { status: 400, headers: { 'Content-Type': 'application/json' } }
    );
  }

  // Validar que sea numérico (TemplateId es INT)
  const templateId = /^\d+$/.test(templateIdRaw) ? Number(templateIdRaw) : null;
  if (templateId === null) {
    return new Response(
      JSON.stringify({ error: 'templateId debe ser numérico' }),
      { status: 400, headers: { 'Content-Type': 'application/json' } }
    );
  }

  try {
    const pool = await getConnectionPool(resolveConnectionEnv(envId));
    const result = await pool.request()
      .input('templateId', templateId)
      .query(`
        SELECT TOP 1
          TemplateId,
          Name,
          Description,
          Config,
          FileSchema,
          Format
        FROM dbo.Template
        WHERE TemplateId = @templateId
      `);

    if (result.recordset.length === 0) {
      return new Response(
        JSON.stringify({ error: `TemplateId ${templateId} no existe en ${envId}` }),
        { status: 404, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const row = result.recordset[0];
    const config = String(row.Config ?? '');

    // Extraer variables %nombre% del Config
    const variables = extractVariables(config);

    return new Response(JSON.stringify({
      templateId: Number(row.TemplateId),
      name: row.Name ?? '',
      description: row.Description ?? '',
      format: row.Format ?? null,
      fileSchema: row.FileSchema ?? null,
      configSize: config.length,                 
      variables,                                 
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });

  } catch (error: any) {
    console.error('[template-config] Error:', error);
    return new Response(
      JSON.stringify({ error: error.message }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};

/**
 * Extrae variables con sintaxis `%variable%` del HTML/Config.
 * - Devuelve strings SIN los `%` para que el frontend los envuelva.
 * - Deduplica.
 * - Filtra variables vacías (`%%` o `% %`).
 * - Filtra variables muy largas (probablemente HTML, no variables).
 */
function extractVariables(config: string): string[] {
  const regex = /%([a-zA-Z_][a-zA-Z0-9_]*)%/g;
  const found = new Set<string>();

  let match: RegExpExecArray | null;
  while ((match = regex.exec(config)) !== null) {
    const name = match[1].trim();
    if (name.length > 0) {
      found.add(name);
    }
  }

  return Array.from(found).sort();
}