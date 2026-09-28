export const conference = {
  _room: null as any,
  get membersCount() {
    return this._room?.getParticipants().length + 1;
  },
  getConnectionState() {
    return this._room && this._room?.getConnectionState();
  },
  getStats() {
    return this._room && this._room?.connectionQuality.getStats();
  },
};
