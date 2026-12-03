export async function readCaptureResponse(response) {
  let result;
  try {
    result = JSON.parse(await response.text());
    if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error('Invalid response');
  } catch {
    const error = new Error('The local scraper service returned an invalid response. Refresh the page and try again.');
    error.retryable = response.status >= 500;
    throw error;
  }
  if (!response.ok) {
    const error = new Error(typeof result.error === 'string' ? result.error : 'The scraper request failed.');
    error.retryable = result.retryable === true;
    throw error;
  }
  return result;
}
