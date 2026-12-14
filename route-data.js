import { defineRouteMiddleware } from '@astrojs/starlight/route-data';

// No left sidebar with the list of the lessons: they are chosen from the home
// page, and each page keeps its table of contents (right) and previous/next links.
export const onRequest = defineRouteMiddleware((context) => {
  context.locals.starlightRoute.hasSidebar = false;
});
