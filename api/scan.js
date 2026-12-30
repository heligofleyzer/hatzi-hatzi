const VISION_MODELS = [
  'meta-llama/llama-4-maverick-17b-128e-instruct',
  'meta-llama/llama-4-scout-17b-16e-instruct',
  'llama-3.2-90b-vision-preview',
  'llama-3.2-11b-vision-preview'
];

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'GROQ_API_KEY is not configured on the server' });
  }

  try {
    const { image, prompt } = req.body || {};
    if (typeof image !== 'string' || !image.startsWith('data:image/jpeg;base64,') || image.length > 4_000_000) {
      return res.status(413).json({ error: 'Invalid or too large image payload' });
    }

    const receiptPrompt = typeof prompt === 'string' && prompt.trim()
      ? prompt.trim()
      : 'Extract only purchased product names and final line prices from this Israeli Hebrew/English receipt. Return ONLY valid JSON: {"products":[{"name":"string","agorot":1234,"before":1234,"discount":0,"quantity":1,"unit":1234,"uncertain":false}],"cash":false,"totalAgorot":1234}. Exclude VAT lines, totals, subtotals, credit card, change, headers, barcodes, and store footers.';

    let lastStatus = 502;
    let lastBody = '';

    for (const model of VISION_MODELS) {
      const upstream = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model,
          temperature: 0,
          max_completion_tokens: 7600,
          response_format: { type: 'json_object' },
          messages: [
            {
              role: 'user',
              content: [
                { type: 'text', text: receiptPrompt },
                { type: 'image_url', image_url: { url: image } }
              ]
            }
          ]
        })
      });

      const bodyText = await upstream.text();
      if (upstream.ok) {
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Content-Type', 'application/json');
        return res.status(200).send(bodyText);
      }

      lastStatus = upstream.status;
      lastBody = bodyText;
      if (upstream.status !== 404 && upstream.status !== 400) {
        break;
      }
    }

    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/json');
    return res.status(lastStatus).send(lastBody);
  } catch (err) {
    console.error('Vercel /api/scan error:', err);
    return res.status(502).json({ error: 'Upstream Groq request failed' });
  }
}
