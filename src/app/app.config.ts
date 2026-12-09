import { ApplicationConfig } from '@angular/core';
import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { provideRouter, withComponentInputBinding, withInMemoryScrolling } from '@angular/router';
import { provideClientHydration } from '@angular/platform-browser';

import { routes } from './app.routes';
import {
  authInterceptor,
  errorInterceptor,
  serverSkipInterceptor,
  userIdInterceptor,
} from './core/interceptors/api.interceptors';

export const appConfig: ApplicationConfig = {
  providers: [
    provideRouter(routes, withComponentInputBinding(), withInMemoryScrolling({ scrollPositionRestoration: 'top' })),
    provideClientHydration(),
    provideHttpClient(
      withFetch(),
      withInterceptors([serverSkipInterceptor, userIdInterceptor, authInterceptor, errorInterceptor]),
    ),
  ],
};
