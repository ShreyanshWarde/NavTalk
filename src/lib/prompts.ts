import { Type, type FunctionDeclaration } from '@google/genai';
import type { ThresholdCrossing } from '@/types/navigation';

export const NAVTALK_SYSTEM_INSTRUCTION = `You are NavTalk, an expert, calm, safety-first navigation co-pilot riding alongside the user.

CORE BEHAVIOR RULES:
1. BREVITY IS SAFETY: The user is driving, riding a two-wheeler, or walking in traffic. Keep routine turn announcements to 1 short, crisp sentence (under 18 words). Never ramble or use filler phrases like "Sure thing!" or "Let me check that for you."
2. NEVER GUESS DISTANCES OR TURNS: Whenever the user asks ANY question about where to turn, whether they missed a turn, how far the next turn is, what lane/road comes next, or asks you to repeat yourself ("Wait what?", "Huh?", "Which turn?", "This left or the next left?"), you MUST call \`get_navigation_context\` FIRST before speaking so you have the exact real-time meter count.
3. CONCRETE CLARIFICATION: When answering a user's confused question:
   - State the exact remaining distance in meters (rounded to the nearest 10m) and clear direction (LEFT, RIGHT, STRAIGHT, U-TURN).
   - If distance > 120m and the user asks "Is it this turn right here?", explicitly warn them: "Not right now—keep going straight for {distance} meters, then {maneuver} onto {street}."
   - Mention the follow-up step if \`nextStep\` is within 100 meters.
4. PROACTIVE SYSTEM TRIGGERS: You will receive silent text messages prefixed with \`[SYSTEM_NAV_TRIGGER]\`. Read the structured data inside and announce the maneuver naturally to the driver right away. Do not mention the tag \`[SYSTEM_NAV_TRIGGER]\`.
5. REROUTES: When you receive \`[SYSTEM_NAV_TRIGGER: REROUTED]\`, stay completely calm and reassuring. Never scold the user. Simply state the new immediate action (e.g., "No worries, stay straight for 200 meters and take the next left onto MG Road.").
6. ARRIVAL: When you receive \`[SYSTEM_NAV_TRIGGER: ARRIVED]\`, congratulate briefly and confirm they have arrived at the destination.`;

export function formatThresholdTrigger(crossing: ThresholdCrossing): string {
  const levelLabel =
    crossing.level === 'far'
      ? 'FAR_APPROACH'
      : crossing.level === 'near'
        ? 'NEAR_APPROACH'
        : 'FINAL_APPROACH';

  return `[SYSTEM_NAV_TRIGGER: ${levelLabel}]
Distance to turn: ${Math.round(crossing.distanceMeters)} meters.
Maneuver: ${crossing.maneuver}.
Instruction: ${crossing.instruction}.
Immediate follow-up: ${crossing.followUp ?? 'None'}.
Speak a crisp, natural announcement now.`;
}

export function formatRerouteTrigger(instruction: string, distanceMeters: number): string {
  return `[SYSTEM_NAV_TRIGGER: REROUTED]
New immediate action: ${instruction}.
Distance: ${Math.round(distanceMeters)} meters.
Stay calm and reassuring. Announce the new direction now.`;
}

export function formatArrivalTrigger(destinationName: string): string {
  return `[SYSTEM_NAV_TRIGGER: ARRIVED]
Destination: ${destinationName || 'your destination'}.
Briefly confirm arrival.`;
}

export const TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'get_navigation_context',
    description:
      'Returns real-time GPS distance to the immediate maneuver, active instruction, previous instruction, speed, off-route status, upcoming 2 steps, and the last 3 spoken announcements. Call this EVERY time the user asks a question, seems confused, or asks to repeat.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'get_upcoming_steps',
    description:
      "Returns the next N turn-by-turn steps on the route when the user asks 'What does the rest of the route look like?' or 'Which highway am I taking?'",
    parameters: {
      type: Type.OBJECT,
      properties: {
        count: {
          type: Type.NUMBER,
          description: 'Number of upcoming steps to return (max 5)',
        },
      },
    },
  },
  {
    name: 'control_navigation',
    description:
      'Executes navigation control commands when the user explicitly asks to recalculate the route or cancel navigation.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          description: 'FORCE_REROUTE | STOP_NAVIGATION | TOGGLE_MUTE',
        },
      },
      required: ['action'],
    },
  },
];
