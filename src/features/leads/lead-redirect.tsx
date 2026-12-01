import { useEffect } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { leadsApi } from "../../services/leads";
import { useResource } from "../../app/useResource";
import { ErrorText, LoadingSkeleton } from "../../components/shared";
import { T } from "../../app/copy";

// FLOW-386: every record opens the Event page. /leads/:id (old links, saved
// bookmarks, notifications) finds the record, by its id or a pre-FLOW-375 lead
// id, and opens /events/:id in its place.
export function LeadRedirect() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const lead = useResource(["leads", id, "redirect"], () => leadsApi.get(id));
  const to = lead.data?.id;
  useEffect(() => {
    if (to) navigate(`/events/${to}`, { replace: true });
  }, [to, navigate]);
  if (lead.error)
    return (
      <>
        <Link to="/leads" className="back-link">
          <T id="lead-detail.lead-detail.all-leads">← All leads</T>
        </Link>
        <ErrorText message={lead.error} />
      </>
    );
  return <LoadingSkeleton />;
}
