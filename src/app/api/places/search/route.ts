import { NextRequest, NextResponse } from 'next/server';
import type { LatLng, PlaceSuggestion } from '@/types/navigation';

export const dynamic = 'force-dynamic';

interface SearchBody {
  input: string;
  locationBias?: LatLng;
}

export async function POST(req: NextRequest) {
  const apiKey = process.env.GOOGLE_MAPS_SERVER_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: 'GOOGLE_MAPS_SERVER_API_KEY is not configured' },
      { status: 500 }
    );
  }

  let body: SearchBody;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  if (!body.input || body.input.trim().length < 2) {
    return NextResponse.json({ suggestions: [] });
  }

  const payload: Record<string, unknown> = {
    input: body.input.trim(),
    languageCode: 'en',
  };

  if (body.locationBias) {
    payload.locationBias = {
      circle: {
        center: {
          latitude: body.locationBias.latitude,
          longitude: body.locationBias.longitude,
        },
        radius: 25000.0,
      },
    };
  }

  try {
    const googRes = await fetch(
      'https://places.googleapis.com/v1/places:autocomplete',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask':
            'suggestions.placePrediction.placeId,suggestions.placePrediction.text.text,suggestions.placePrediction.structuredFormat',
        },
        body: JSON.stringify(payload),
      }
    );

    const data = await googRes.json();
    if (!googRes.ok) {
      console.error('Places autocomplete error', data);
      return NextResponse.json(
        { error: data.error?.message || 'Places API failed', details: data },
        { status: googRes.status }
      );
    }

    const suggestions: PlaceSuggestion[] = (data.suggestions ?? [])
      .map(
        (s: {
          placePrediction?: {
            placeId?: string;
            text?: { text?: string };
            structuredFormat?: {
              mainText?: { text?: string };
              secondaryText?: { text?: string };
            };
          };
        }) => {
          const p = s.placePrediction;
          if (!p?.placeId) return null;
          return {
            placeId: p.placeId,
            mainText: p.structuredFormat?.mainText?.text || p.text?.text || '',
            secondaryText: p.structuredFormat?.secondaryText?.text || '',
            fullText: p.text?.text || '',
          } satisfies PlaceSuggestion;
        }
      )
      .filter(Boolean);

    return NextResponse.json({ suggestions });
  } catch (error) {
    console.error('Places search failed', error);
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : 'Places search failed',
      },
      { status: 500 }
    );
  }
}
