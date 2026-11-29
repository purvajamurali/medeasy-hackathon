/**
 * Telephony adapter.
 *
 * The prototype ships with a SIMULATED provider: a "call" is a ringing
 * reminder that the patient answers in the MedEasy patient app (phone UI with
 * speech + keypad). To go live, implement the same interface with an Indian
 * IVR / CPaaS provider (e.g. Exotel, Knowlarity, Twilio) — place an outbound
 * call, play `script` with TTS in `script.lang`, collect DTMF/speech, and POST
 * the result to /api/telephony/callback.
 */
const simulated = {
  name: 'simulated',
  async placeCall(/* { reminder, patient, script } */) {
    return { providerCallId: null, status: 'ringing' };
  },
};

const providers = { simulated };

function getProvider() {
  return providers[process.env.TELEPHONY_PROVIDER || 'simulated'] || simulated;
}

module.exports = { getProvider };
