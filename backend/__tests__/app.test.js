const { Model } = require('sequelize');
const { Server } = require('node:http');
const sequelize = require('../config/database');

afterEach(() => jest.restoreAllMocks());

test('importing the Express app does not start the runtime or prepare the session table', () => {
    const authenticate = jest.spyOn(sequelize, 'authenticate');
    const sync = jest.spyOn(Model, 'sync');
    const listen = jest.spyOn(Server.prototype, 'listen');
    const schedule = jest.spyOn(global, 'setInterval');

    const app = require('../server');

    expect(typeof app).toBe('function');
    expect(authenticate).not.toHaveBeenCalled();
    expect(sync).not.toHaveBeenCalled();
    expect(listen).not.toHaveBeenCalled();
    expect(schedule).not.toHaveBeenCalled();
});
