// Shrinks one photo off the page. Stopping is done by terminating.
import { shrink, type ShrinkJob } from './shrink';
import { serve } from './worker-serve';

serve((job: ShrinkJob) => shrink(job, new AbortController().signal));
