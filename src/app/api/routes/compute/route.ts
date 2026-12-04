import { NextRequest, NextResponse } from 'next/server';
import { normalizeGoogleRoute } from '@/lib/route-normalize';
import type { LatLng, TravelMode } from '@/types/navigation';

export const dynamic = 'force-dynamic';

const FIELD_MASK =
  'routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline,routes.legs.steps.distanceMeters,routes.legs.steps.staticDuration,routes.legs.steps.polyline.encodedPolyline,routes.legs.steps.startLocation,routes.legs.steps.endLocation,routes.legs.steps.navigationInstruction,routes.legs.steps.localizedValues';

interface ComputeBody {
  origin: LatLng;
  destination: LatLng | { placeId: string };
  travelMode: TravelMode;
  heading?: number;
  destinationName?: string;
}

export async function POST(req: NextRequest) {
  const apiKey = process.env.GOOGLE_MAPS_SERVER_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: 'GOOGLE_MAPS_SERVER_API_KEY is not configured' },
      { status: 500 }
    );
  }

  let body: ComputeBody;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  if (!body.origin || !body.destination || !body.travelMode) {
    return NextResponse.json(
      { error: 'origin, destination, and travelMode are required' },
      { status: 400 }
    );
  }

  const travelMode = body.travelMode;
  const originWaypoint: Record<string, unknown> = {
    location: {
      latLng: {
        latitude: body.origin.latitude,
        longitude: body.origin.longitude,
      },
    },
  };

  if (typeof body.heading === 'number' && !Number.isNaN(body.heading)) {
    (originWaypoint.location as Record<string, unknown>).heading = body.heading;
  }

  let destinationWaypoint: Record<string, unknown>;
  let destinationLatLng: LatLng = { latitude: 0, longitude: 0 };

  if ('placeId' in body.destination && body.destination.placeId) {
    destinationWaypoint = { placeId: body.destination.placeId };
  } else {
    const dest = body.destination as LatLng;
    destinationLatLng = dest;
    destinationWaypoint = {
      location: {
        latLng: {
          latitude: dest.latitude,
          longitude: dest.longitude,
        },
      },
    };
  }

  const payload: Record<string, unknown> = {
    origin: originWaypoint,
    destination: destinationWaypoint,
    travelMode,
    languageCode: 'en-US',
    units: 'METRIC',
  };

  // WALK rejects routingPreference
  if (travelMode !== 'WALK') {
    payload.routingPreference = 'TRAFFIC_AWARE';
  }

  try {
    const googRes = await fetch(
      'https://routes.googleapis.com/directions/v2:computeRoutes',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask': FIELD_MASK,
        },
        body: JSON.stringify(payload),
      }
    );

    const data = await googRes.json();
    if (!googRes.ok) {
      console.error('Routes API error', data);
      return NextResponse.json(
        { error: data.error?.message || 'Routes API failed', details: data },
        { status: googRes.status }
      );
    }

    const googleRoute = data.routes?.[0];
    if (!googleRoute) {
      return NextResponse.json(
        { error: 'No routes found for the given origin/destination' },
        { status: 404 }
      );
    }

    // Prefer last step end as destination coords if placeId was used
    const lastLeg = googleRoute.legs?.[googleRoute.legs.length - 1];
    const lastStep = lastLeg?.steps?.[lastLeg.steps.length - 1];
    if (lastStep?.endLocation?.latLng) {
      destinationLatLng = lastStep.endLocation.latLng;
    }

    const normalized = normalizeGoogleRoute(
      googleRoute,
      travelMode,
      body.destinationName || 'Destination',
      destinationLatLng
    );

    return NextResponse.json({ route: normalized });
  } catch (error) {
    console.error('Route compute failed', error);
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : 'Route computation failed',
      },
      { status: 500 }
    );
  }
}
