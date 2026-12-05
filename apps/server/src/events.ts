type Client = { send: (data: string) => void };

const clients = new Set<Client>();

export function addClient(client: Client): void {
  clients.add(client);
}

export function removeClient(client: Client): void {
  clients.delete(client);
}

export function clientCount(): number {
  return clients.size;
}

export function broadcast(payload: unknown): void {
  const msg = JSON.stringify(payload);
  for (const client of clients) {
    try {
      client.send(msg);
    } catch {
      clients.delete(client);
    }
  }
}
