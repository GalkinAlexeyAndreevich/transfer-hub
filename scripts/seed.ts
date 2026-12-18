import 'dotenv/config';
import { HeadBucketCommand, S3Client } from '@aws-sdk/client-s3';
import { hashPassword } from '../src/common/helpers/password';
import databaseConfig from '../src/config/database.config';
import demoSeedConfig from '../src/config/demo-seed.config';
import s3Config from '../src/config/s3.config';
import { DatabaseService } from '../src/database/database.service';
import { AvatarsRepository } from '../src/modules/avatars/avatars.repository';
import { MAX_ACTIVE_AVATARS } from '../src/modules/avatars/constants/avatar.constants';
import { createUserSchema } from '../src/modules/users/dto/create-user.dto';
import { UsersRepository } from '../src/modules/users/users.repository';
import type { FilesService } from '../src/providers/files/files.service';
import { S3Service } from '../src/providers/files/s3/s3.service';
import { createAvatarImage } from './support/avatar-image';
import { runDemoSeedTransaction } from './support/demo-seed.repository';

const users = [
  {
    name: 'alexey',
    age: 28,
    balance: '1000.00',
    description: 'Пишу код и катаюсь на велосипеде.',
    avatars: 3,
  },
  {
    name: 'anna',
    age: 25,
    balance: '500.50',
    description: 'Люблю путешествия, кофе и фотографию.',
    avatars: 2,
  },
  {
    name: 'dmitry',
    age: 32,
    balance: '0.00',
    description: 'Играю на гитаре и хожу в горы.',
    avatars: 1,
  },
  {
    name: 'elena',
    age: 27,
    balance: '2500.00',
    description: 'Занимаюсь дизайном и рисую акварелью.',
    avatars: 3,
  },
  {
    name: 'ivan',
    age: 24,
    balance: '100.00',
    description: 'Изучаю языки и играю в настольные игры.',
    avatars: 2,
  },
  {
    name: 'maria',
    age: 30,
    balance: '750.25',
    description: 'Читаю книги и пеку хлеб.',
    avatars: 1,
  },
  {
    name: 'maxim',
    age: 35,
    balance: '1500.00',
    description: 'Бегаю по утрам и готовлю новые блюда.',
    avatars: 3,
  },
  {
    name: 'olga',
    age: 26,
    balance: '300.75',
    description: 'Люблю музеи, театр и долгие прогулки.',
    avatars: 2,
  },
  {
    name: 'pavel',
    age: 29,
    balance: '50.00',
    description: 'Собираю винил и путешествую на машине.',
    avatars: 1,
  },
  {
    name: 'sofia',
    age: 23,
    balance: '2000.00',
    description: 'Учусь программировать и занимаюсь йогой.',
    avatars: 1,
  },
];

async function main() {
  const { password } = demoSeedConfig();
  const storage = s3Config();
  const database = new DatabaseService({
    ...databaseConfig(),
    connectionTimeoutMillis: 5000,
  });
  const client = new S3Client({
    endpoint: storage.endpoint,
    region: storage.region,
    forcePathStyle: true,
    credentials: {
      accessKeyId: storage.accessKeyId,
      secretAccessKey: storage.secretAccessKey,
    },
  });
  const files = new S3Service(client, storage.bucket);
  try {
    await client.send(new HeadBucketCommand({ Bucket: storage.bucket }));
    const result = await seed(database, files, password);
    console.table(result.summary);
    console.info(
      `Created ${result.createdUsers} users and ${result.createdAvatars} avatars.`,
    );
  } finally {
    await database.onApplicationShutdown();
    files.onApplicationShutdown();
  }
}

export async function seed(
  database: DatabaseService,
  files: FilesService,
  password: string,
) {
  const usersRepository = new UsersRepository(database);
  const avatarsRepository = new AvatarsRepository(database);
  const uploadedKeys: string[] = [];

  try {
    return await runDemoSeedTransaction(database.db, async (trx) => {
      let createdUsers = 0;
      let createdAvatars = 0;
      const summary: {
        id: number;
        login: string;
        balance: string;
        avatars: number;
      }[] = [];

      for (const fixture of users) {
        const dto = createUserSchema.parse({
          login: `demo_${fixture.name}`,
          email: `demo_${fixture.name}@example.com`,
          password,
          age: fixture.age,
          description: fixture.description,
        });
        let user = await usersRepository.findByLoginOrEmailForUpdate(
          dto.login,
          dto.email,
          trx,
        );

        if (user && (user.login !== dto.login || user.email !== dto.email)) {
          throw new Error(
            `Demo account conflicts with an existing user: ${dto.login}`,
          );
        }

        if (!user) {
          user = await usersRepository.createWithBalance(
            {
              login: dto.login,
              email: dto.email,
              password_hash: await hashPassword(dto.password),
              age: dto.age,
              description: dto.description ?? null,
              balance: fixture.balance,
            },
            trx,
          );
          createdUsers++;
        } else {
          // Restore demo balances so repeated runs can restart transfer scenarios.
          user = await usersRepository.setBalance(
            user.id,
            fixture.balance,
            trx,
          );
        }

        const existing = await avatarsRepository.findKeysIncludingDeleted(
          user.id,
          trx,
        );
        let activeCount = existing.activeCount;

        for (let index = 1; index <= fixture.avatars; index++) {
          const key = `avatars/${user.id}/seed-${index}.png`;
          // Also respect avatars that were intentionally soft-deleted after seeding.
          if (existing.keys.has(key)) continue;
          if (activeCount >= MAX_ACTIVE_AVATARS) {
            throw new Error(`Avatar limit reached for ${user.login}`);
          }

          const image = createAvatarImage(`${dto.login}:${index}`);
          // Track before uploading, including requests with an uncertain outcome.
          uploadedKeys.push(key);
          await files.upload(key, image, 'image/png');
          await avatarsRepository.create(user.id, key, trx);
          activeCount++;
          createdAvatars++;
        }

        summary.push({
          id: user.id,
          login: user.login,
          balance: user.balance,
          avatars: activeCount,
        });
      }

      return { createdUsers, createdAvatars, summary };
    });
  } catch (error: unknown) {
    // The database transaction rolls back; remove only objects from this run.
    for (const key of uploadedKeys) {
      try {
        await files.remove(key);
      } catch {
        console.error(`Could not clean up S3 object: ${key}`);
      }
    }
    throw error;
  }
}

if (require.main === module) {
  void main().catch((error: unknown) => {
    console.error(
      'Demo seed failed:',
      error instanceof Error ? error.message : 'Unknown error',
    );
    process.exitCode = 1;
  });
}
