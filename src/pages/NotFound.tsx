import { Link, useLocation } from "react-router-dom";
import { Compass } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/common/EmptyState";

const NotFound = () => {
  const location = useLocation();

  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <EmptyState
        icon={Compass}
        title="This page does not exist"
        description={`Nothing lives at ${location.pathname}.`}
        action={
          <Button asChild>
            <Link to="/">Back to accounts</Link>
          </Button>
        }
      />
    </div>
  );
};

export default NotFound;
