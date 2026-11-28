-- Paid swaps, simplified: an amount on a swap request (or a direct offer) stays, and whoever approves sees
-- whom to pay and how much. The app no longer records or tracks payments: the people are friends and settle
-- it between themselves (e.g. in PayBox).
--
-- Accepting a paid swap no longer writes a payment record or sends "pay" / "received" notices. Only when an
-- admin approves for the shift's owner is the owner told what was agreed, since they did not see it.
-- Existing payment records stay in the table, untouched; the functions that tracked them are removed.

create or replace function public._create_payment(p_night date, p_slot smallint, p_payer text, p_payee_id uuid,
                                                  p_payee text, p_amount integer, p_source text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public._same_name((public._me()).display_name, p_payer) then
    return;
  end if;
  perform public._notify_name(
    p_payer,
    'סוכם תשלום של ₪' || p_amount || ' ל-' || p_payee,
    'מנהל אישר את החילוף על המשמרת ב-' || public._shift_label(p_night, p_slot) || ', שבו סוכם ₪' || p_amount
      || ' ל-' || p_payee || '. התשלום ביניכם, למשל בפייבוקס.');
end;
$$;

drop function if exists public.my_payments();
drop function if exists public.admin_open_payments();
drop function if exists public.mark_payment_paid(bigint);
drop function if exists public.mark_payment_received(bigint);
drop function if exists public.payment_not_received(bigint);
drop function if exists public.admin_cancel_payment(bigint);
drop function if exists public.payment_contact(bigint);
drop function if exists public.my_payment_details();
drop function if exists public.set_my_payment_details(text, text);
drop function if exists public.set_my_payment_link(text);
drop function if exists public._payment_for(bigint);
drop function if exists public._is_payer(public.profiles, public.swap_payments);
