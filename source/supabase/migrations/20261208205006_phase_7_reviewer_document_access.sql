-- Reviewers need to view the original source documents in the review workspace.
-- Grant only the existing documents.download permission to the tenant reviewer_approver role.
insert into public.role_permissions(role_id,permission_code)
select id,'documents.download'
from public.roles
where code='reviewer_approver' and scope='tenant'
on conflict do nothing;
