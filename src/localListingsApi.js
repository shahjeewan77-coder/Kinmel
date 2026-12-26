export async function requestLocalListingsApi(supabase, path, { method = 'GET', body } = {}) {
  const { data, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw new Error(`Could not read the sign-in session: ${sessionError.message}`);

  const headers = {};
  if (data.session?.access_token) {
    headers.Authorization = `Bearer ${data.session.access_token}`;
  }
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  let response;
  try {
    response = await fetch(path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    throw new Error(`Could not reach the local PostgreSQL API. Make sure the Vite dev server is running. ${error.message}`);
  }

  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error('The local PostgreSQL API returned an invalid response.');
  }

  if (!response.ok) {
    throw new Error(result.error || `Local database request failed (${response.status}).`);
  }

  return result;
}
