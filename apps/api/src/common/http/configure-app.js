import helmet from 'helmet';

export function configureApp(app) {
  app.set('trust proxy', 1);

  app.use(helmet());

  return app;
}
