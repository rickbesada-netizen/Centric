import { useEffect, useState } from 'react';
import { cloud } from './api';
import { phoneOf, showPhone } from './logic';
import { Btn, Field, Txt, useJob } from './ui';

const plain = (m: string) => /expired|invalid.*(otp|token)|token.*invalid/i.test(m) ? "That code isn't right, or it has expired."
  : /rate limit|security purposes|too many/i.test(m) ? 'Too many tries. Wait a minute, then ask for a new code.'
  : /already.*(registered|exists)/i.test(m) ? 'That number already has a Centric account.'
  : /fetch|network/i.test(m) ? 'No connection. Try again in a moment.'
  : /provider|sms|sending/i.test(m) ? "Centric couldn't send a text to that number. Check it and try again." : m;

/** Mobile number, then the texted code. With `change`, moves the signed-in account to a new number instead. */
export function PhoneSignIn({ change, done }: { change?: boolean; done: () => Promise<void> }) {
  const [typed, setTyped] = useState(''), [sentTo, setSentTo] = useState(''), [code, setCode] = useState(''), [wait, setWait] = useState(0), [busy, run] = useJob();
  const phone = phoneOf(typed);
  useEffect(() => { if (!wait) return; const x = setTimeout(() => setWait(wait - 1), 1000); return () => clearTimeout(x); }, [wait]);
  const send = (to: string) => run(async () => {
    const { error } = change ? await cloud!.auth.updateUser({ phone: to }) : await cloud!.auth.signInWithOtp({ phone: to });
    if (error) throw new Error(plain(error.message));
    setSentTo(to); setCode(''); setWait(60);
  });
  const check = (token: string) => run(async () => {
    const { error } = await cloud!.auth.verifyOtp({ phone: sentTo, token, type: change ? 'phone_change' : 'sms' });
    if (error) throw new Error(plain(error.message));
    await done();
  });
  if (!sentTo) return <>
    <Field label={change ? 'New mobile number' : 'Mobile number'} placeholder="0412 345 678" keyboardType="phone-pad" autoComplete="tel" textContentType="telephoneNumber" value={typed} onChangeText={setTyped} />
    <Txt size={14} soft>We'll text you a 6-digit code. For a number outside Australia, start with + and the country code.</Txt>
    <Btn title="Text me a code" busy={busy} disabled={!phone} onPress={() => send(phone!)} />
  </>;
  return <>
    <Txt>Enter the code sent to {showPhone(sentTo)}.</Txt>
    <Field label="6-digit code" keyboardType="number-pad" autoComplete="sms-otp" textContentType="oneTimeCode" maxLength={6} value={code} editable={!busy}
      onChangeText={v => { const c = v.replace(/\D/g, ''); setCode(c); if (c.length === 6 && !busy) check(c); }} />
    <Btn title="Continue" busy={busy} disabled={code.length !== 6} onPress={() => check(code)} />
    <Btn title={wait ? `Send a new code in ${wait} s` : 'Send a new code'} kind="plain" disabled={busy || wait > 0} onPress={() => send(sentTo)} />
    <Btn title="Use a different number" kind="plain" disabled={busy} onPress={() => setSentTo('')} />
  </>;
}
