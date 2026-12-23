-- Retain business classification so deletion cannot bypass suspended-partner asset restrictions.
-- This forward migration also repairs databases that already applied the original cascade FK.
begin;
alter table public.partner_invitations
  drop constraint partner_invitations_invitation_id_fkey;
alter table public.partner_invitations
  add constraint partner_invitations_invitation_id_fkey
  foreign key (invitation_id) references public.invitations(id) on delete restrict;
commit;
