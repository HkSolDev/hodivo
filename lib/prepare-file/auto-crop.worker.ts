// Finds and cuts one photo off the page.
import { cropDocument } from './auto-crop-job';
import { serve } from './worker-serve';

serve(cropDocument);
