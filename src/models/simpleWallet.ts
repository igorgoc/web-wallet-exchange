import { SimpleAccount } from './simpleAccount';
import { AddressBook } from './addressBook';
import {Label} from './label';

export interface EncryptedRemoteKeyRecord {
    algo: string;
    encrypted: string;
    iv: string;
    publicKey?: string;
}

export class SimpleWallet{

    name: string;
    networkName: string;
    accounts: SimpleAccount[];
    contacts: AddressBook[] = [];
    labels: Label[] = [];
    remoteKeys: Record<string, EncryptedRemoteKeyRecord> = {};

    constructor(name: string, networkName: string, accounts: SimpleAccount[]){
        this.name = name;
        this.networkName = networkName;
        this.accounts = accounts;
    }
}